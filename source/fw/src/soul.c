/*
 * Soul: dead zones, Intent Trigger and Key Print for libhmk boards.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 *
 * The logic lives in core/soul_core.c (tested on the PC with `make -C core
 * test`); this file stores the settings and answers the control app.
 */
#include "soul.h"
#include "soul_live.h"
#include "soul_plus.h"
#include "soul_rest.h"

#if defined(SOUL_SETTINGS_OFFSET)

#include "eeconfig.h"
#include "hardware/hardware.h"
#include "matrix.h"
#include "wear_leveling.h"
#include "layout.h"
#include "advanced_keys.h"
#include "hid.h"
#include "keycodes.h"
#include "soul_events.h"
#include "soul_lanes.h"
#include "soul_usb.h"
#include "usb_poll.h"
#include "soul_small.h"
#if defined(SA_USB_LOCK)
#include "soul_at32_hw.h"
#endif

#include <string.h>

_Static_assert(sizeof(eeconfig_t) <= SOUL_SETTINGS_OFFSET,
               "libhmk settings run into the Soul settings");
_Static_assert(SOUL_SETTINGS_OFFSET + sizeof(soul_settings_t) <= WL_VIRTUAL_SIZE,
               "Soul settings do not fit the settings space");

const soul_settings_t *soul_settings;
key_print_t soul_kp;
soul_bump_t soul_bump;
lp_learned_t soul_lp_learned[NUM_KEYS];
lp_key_t soul_lp_keys[NUM_KEYS];
bool soul_lp_dirty;
soul_shadow_t soul_shadow;
soul_noise_t soul_noise[SOUL_NOISE_KEYS];
#if SOUL_ECHO_ON
soul_echo_t soul_echo;
#endif

#if defined(MATRIX_QUIET_KEYS) && defined(__arm__)
// Runs once a command or once a power-up: small, not fast (the room pays for
// the quiet keys in matrix.c)
#define SOUL_COLD __attribute__((optimize("Os", "no-move-loop-invariants")))
#else
#define SOUL_COLD
#endif
// More of the same, only where the room is needed: the MadLions V2 build
#if defined(SOUL_AT32_VENDOR)
#define SOUL_COLD_AT32 SOUL_COLD
#else
#define SOUL_COLD_AT32
#endif

#if !defined(SOUL_INFO_REV)
// Host tests, which build.py does not build
#define SOUL_INFO_REV 8
#endif

#define SOUL_WRITE(field, value, len)                                          \
  wear_leveling_write(SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, field), \
                      value, len)

#if !defined(SOUL_NO_LOWEST)
// 4.0: what else the keys learned, kept beside the settings (see
// SOUL_MORE_OFFSET): written with nothing learned in it
static bool soul_more_clear(void);
#endif

//--------------------------------------------------------------------+
// Time
//--------------------------------------------------------------------+

uint32_t soul_now_us(void) {
  static uint32_t last_cycles, us, rem;
  const uint32_t cycles = board_cycle_count();
  // Unsigned difference is right across the counter wrap; called every scan,
  // so the gap is always far below 25 s
  rem += cycles - last_cycles;
  last_cycles = cycles;
  const uint32_t per_us = F_CPU / 1000000;
  us += rem / per_us;
  rem %= per_us;
  return us;
}

__attribute__((weak)) bool soul_usb_high_speed(void) { return false; }

//--------------------------------------------------------------------+
// STATS (0xB3, 2.10): how fast the main loop goes and how long key reports
// wait, counted over 1 s windows. A few adds per pass; the times come from
// the microsecond clock. The host wait runs from just before the report goes
// into the endpoint to the USB interrupt that says the host took it
// (SOUL_STATS_KB_IRQ boards, r6), else to when the main loop sees it
// (TinyUSB's callback), up to one pass late: on Soul AT32 a pass is a whole
// scan, so every wait read as the scan time and every report as missed.
//--------------------------------------------------------------------+

#if SOUL_STATS
// The window being counted
static struct {
  uint32_t start_ms;
  uint32_t passes, frames, columns;
  uint32_t wait_sum, wait_n, wait_max, missed;
  uint32_t s2r_sum, s2r_n, s2r_max;
#if defined(MATRIX_LIVE)
  uint32_t live_sum, live_gaps, live_n;
#endif
} st_now;
// The last whole window, as STATS reports it
static struct {
  uint32_t passes, frames;
#if defined(MATRIX_LIVE)
  uint16_t live_avg, live_n;
#endif
  uint16_t columns10, wait_avg, wait_max, missed, s2r_avg, s2r_max, s2r_n;
} st_out;
// A key changed in this pass (when its column was read); the change the
// waiting report carries; when the report went into the endpoint
static bool st_seen, st_pend, st_loaded;
static uint32_t st_seen_us, st_pend_us;
// Cycle counter when the report went in / when the USB interrupt saw the
// host take it (valid while st_irq_taken)
static uint32_t st_load_cyc;
static volatile uint32_t st_irq_cyc;
static volatile bool st_irq_taken;

static uint16_t st_avg(uint32_t sum, uint32_t n) {
  if (!n)
    return 0;
  const uint32_t v = sum / n;
  return (uint16_t)(v > 0xFFFF ? 0xFFFF : v);
}

void soul_stats_pass(void) {
  st_seen = false;
  st_now.passes++;
  const uint32_t now = timer_read();
  if (now - st_now.start_ms < 1000)
    return;
  st_out.passes = st_now.passes;
  st_out.frames = st_now.frames;
  const uint32_t c10 = st_now.columns * 10 / st_now.passes;
  st_out.columns10 = (uint16_t)(c10 > 0xFFFF ? 0xFFFF : c10);
  st_out.wait_avg = st_avg(st_now.wait_sum, st_now.wait_n);
  st_out.wait_max =
      (uint16_t)(st_now.wait_max > 0xFFFF ? 0xFFFF : st_now.wait_max);
  st_out.missed = (uint16_t)(st_now.missed > 0xFFFF ? 0xFFFF : st_now.missed);
  st_out.s2r_avg = st_avg(st_now.s2r_sum, st_now.s2r_n);
  st_out.s2r_max = (uint16_t)st_now.s2r_max;
#if defined(MATRIX_LIVE)
  st_out.live_avg = st_avg(st_now.live_sum, st_now.live_gaps);
  st_out.live_n = (uint16_t)st_now.live_n; // (at most ~60,000)
#endif
  st_out.s2r_n = (uint16_t)st_now.s2r_n; // (at most 8000 reports a second)
  memset(&st_now, 0, sizeof(st_now));
  st_now.start_ms = now;
}

void soul_stats_columns(uint32_t n) { st_now.columns += n; }

#if defined(MATRIX_LIVE)
void soul_stats_live(uint32_t gap_us) {
  st_now.live_n++;
  if (gap_us) {
    st_now.live_sum += gap_us;
    st_now.live_gaps++;
  }
}
#endif

void soul_stats_frame(void) { st_now.frames++; }

void soul_stats_change(uint32_t us) {
  if (!st_seen) {
    st_seen = true;
    st_seen_us = us;
  }
}

void soul_stats_kb_waiting(void) {
  // The oldest change not yet in a report. The next change counts for itself:
  // reports go out in the middle of a scan now (r7, layout_column_task)
  if (st_seen && !st_pend) {
    st_pend = true;
    st_pend_us = st_seen_us;
  }
  st_seen = false;
}

// Samples over 65 ms (a suspend, a stalled bus) are counted as 65 ms
static uint32_t st_cap(uint32_t us) { return us > 0xFFFF ? 0xFFFF : us; }

uint8_t soul_usb_poll_khz(void) {
  const bool hs = soul_usb_high_speed();
#if defined(BOARD_USB_HS)
  // The saved rate on a high-speed link (usb_descriptors.c)
  return usb_poll_khz(hs, eeconfig->options.high_polling_rate_enabled,
                      eeconfig->options.poll_slower);
#else
  // bInterval 1 at either speed (the MAD68's high-speed PHY: 8000 Hz)
  return hs ? 8 : 1;
#endif
}

void soul_stats_kb_arm(void) {
  // Before the endpoint has it: its interrupt can come before
  // soul_stats_kb_loaded runs
  st_irq_taken = false;
  st_load_cyc = board_cycle_count();
#if defined(SA_USB_LOCK)
  sa_lock_loaded();
#endif
}

void soul_stats_kb_taken_irq(void) {
  if (!st_irq_taken) {
    st_irq_cyc = board_cycle_count();
    st_irq_taken = true;
  }
}

#if SOUL_TWO_LANES
void soul_stats_kb_handed(void) {
#else
void soul_stats_kb_loaded(void) {
#endif
  if (st_pend) {
    st_pend = false;
    const uint32_t s2r = st_cap(soul_now_us() - st_pend_us);
    st_now.s2r_sum += s2r;
    st_now.s2r_n++;
    if (s2r > st_now.s2r_max)
      st_now.s2r_max = s2r;
  }
#if SOUL_TWO_LANES
}

void soul_stats_kb_loaded(void) {
  soul_stats_kb_handed();
#endif
  st_loaded = true;
}

void soul_stats_kb_taken(void) {
  if (!st_loaded)
    return;
  st_loaded = false;
  const uint32_t taken = st_irq_taken ? st_irq_cyc : board_cycle_count();
  const uint32_t wait = st_cap((taken - st_load_cyc) / (F_CPU / 1000000));
  st_now.wait_sum += wait;
  st_now.wait_n++;
  if (wait > st_now.wait_max)
    st_now.wait_max = wait;
  // Waited past 1.5 poll intervals: the host skipped a poll (the rate in
  // effect: r6, a high-speed link was taken for 8000 Hz at any rate)
  const uint32_t poll_us = 1000u / soul_usb_poll_khz();
  if (wait > poll_us * 3 / 2)
    st_now.missed++;
}
#endif

//--------------------------------------------------------------------+
// Settings
//--------------------------------------------------------------------+

#if defined(SOUL_AT32_UNIVERSAL)
// The movement keys come from the wiring block the key finder wrote
#include "soul_at32.h"
#undef SOUL_KEY_A
#undef SOUL_KEY_D
#undef SOUL_KEY_W
#undef SOUL_KEY_S
static uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
    {255, 255}, {255, 255}, {255, 255}, {255, 255}};
ROOM_COLD static void soul_fill_default_pairs(void) {
  default_pairs[0][0] = sa_key(2);
  default_pairs[0][1] = sa_key(3);
  default_pairs[1][0] = sa_key(4);
  default_pairs[1][1] = sa_key(5);
  for (uint8_t p = 0; p < 2; p++)
    if (default_pairs[p][0] >= NUM_KEYS || default_pairs[p][1] >= NUM_KEYS)
      default_pairs[p][0] = default_pairs[p][1] = 255;
}
#elif defined(SOUL_BOARD_BLOCK)
// The movement keys come from the board block the Soul HE program filled in
#include "soul_board.h"
#undef SOUL_KEY_A
#undef SOUL_KEY_D
#undef SOUL_KEY_W
#undef SOUL_KEY_S
static uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
    {255, 255}, {255, 255}, {255, 255}, {255, 255}};
ROOM_COLD static void soul_fill_default_pairs(void) {
  default_pairs[0][0] = soul_board.key_a;
  default_pairs[0][1] = soul_board.key_d;
  default_pairs[1][0] = soul_board.key_w;
  default_pairs[1][1] = soul_board.key_s;
  for (uint8_t p = 0; p < 2; p++)
    if (default_pairs[p][0] >= NUM_KEYS || default_pairs[p][1] >= NUM_KEYS)
      default_pairs[p][0] = default_pairs[p][1] = 255;
}
#else
static void soul_fill_default_pairs(void) {}
static const uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
#if defined(SOUL_KEY_A) && defined(SOUL_KEY_D)
    {SOUL_KEY_A, SOUL_KEY_D},
#else
    {255, 255},
#endif
#if defined(SOUL_KEY_W) && defined(SOUL_KEY_S)
    {SOUL_KEY_W, SOUL_KEY_S},
#else
    {255, 255},
#endif
    {255, 255},
    {255, 255},
};
#endif

//--------------------------------------------------------------------+
// Key roles (2.08): movement keys, home keys and neighbours
//--------------------------------------------------------------------+

// W A S D (from the default Key Print pairs: the board's own movement keys);
// 255 = none. The neighbour shadow never acts between two of them.
static uint8_t soul_move[4] = {255, 255, 255, 255};

SOUL_COLD ROOM_COLD static void soul_load_move(void) {
  soul_fill_default_pairs();
  for (uint32_t p = 0; p < 2; p++)
    for (uint32_t i = 0; i < 2; i++)
      soul_move[p * 2 + i] = default_pairs[p][i];
}

static bool soul_is_move(uint32_t key) {
  for (uint32_t i = 0; i < 4; i++)
    if (soul_move[i] == key)
      return true;
  return false;
}

// Home keys: fingers rest there (the movement keys, and W A S D, Shift, Ctrl
// and Space on layer 0 of the current profile). Every other key is a reach
// key: Lowest point mode starts it LP_REACH_STEPS stricter.
static bool soul_is_home(uint32_t key) {
  if (key >= NUM_KEYS)
    return false;
  if (soul_is_move(key))
    return true;
  switch (eeconfig->profiles[eeconfig->current_profile].keymap[0][key]) {
  case KC_W:
  case KC_A:
  case KC_S:
  case KC_D:
  case KC_LEFT_SHIFT:
  case KC_LEFT_CTRL:
  case KC_SPACE:
    return true;
  default:
    return false;
  }
}

// The neighbour table: generated from the layout for a fixed build
// (tools/gen_neighbours.py), worked out at start from the key positions of
// the board block (Soul V1) or the wiring block (Soul AT32). NULL = this
// build has no key positions: the neighbour shadow does nothing.
#if defined(SOUL_NEIGHBOURS) && !defined(SOUL_BOARD_BLOCK) && \
    !defined(SOUL_AT32_UNIVERSAL)
_Static_assert(SOUL_NEIGHBOURS_KEYS == NUM_KEYS, "soul_neighbours.h is for another board");
static const soul_nb_t soul_nb_table[NUM_KEYS] = SOUL_NEIGHBOURS;
static const soul_nb_t *soul_nb = soul_nb_table;
#if SOUL_ECHO_ON
// Echo Guard's wider table, worked out at start from the same positions
static soul_nb_t soul_echo_nb_table[NUM_KEYS];
static const soul_nb_t *soul_echo_nb;
static void soul_load_neighbours(void) {
  static const uint8_t pos[NUM_KEYS][3] = SOUL_KEY_POS_QUARTERS;
  memset(soul_echo_nb_table, SOUL_NB_NONE, sizeof(soul_echo_nb_table));
  soul_echo_nb = soul_nb_build_reach(soul_echo_nb_table, NUM_KEYS, &pos[0][0],
                                     &pos[0][1], &pos[0][2], 3,
                                     SOUL_ECHO_REACH)
                     ? soul_echo_nb_table
                     : NULL;
}
#else
static void soul_load_neighbours(void) {}
#endif
#elif (defined(SOUL_BOARD_BLOCK) || defined(SOUL_AT32_UNIVERSAL)) &&            \
    !defined(SOUL_NO_NEIGHBOURS)
static soul_nb_t soul_nb_table[NUM_KEYS];
static const soul_nb_t *soul_nb;
#if SOUL_ECHO_ON
static soul_nb_t soul_echo_nb_table[NUM_KEYS];
static const soul_nb_t *soul_echo_nb;
#endif
SOUL_COLD ROOM_COLD static void soul_load_neighbours(void) {
  soul_nb = NULL;
#if SOUL_ECHO_ON
  soul_echo_nb = NULL;
#endif
#if defined(SOUL_AT32_UNIVERSAL)
  const sa_block_t *b = sa_block();
  if (!b)
    return;
  // key_pos: x, width (quarter keys), row
  const uint8_t *x4 = &b->key_pos[0][0], *w4 = &b->key_pos[0][1],
                *row = &b->key_pos[0][2];
  const uint32_t n = M_MIN(NUM_KEYS, M_MIN(b->num_keys, SA_MAX_KEYS));
#else
  if (!soul_board_ok())
    return;
  // key_pos as the program writes it (app/boardpatch.mjs): x (quarter keys),
  // row, width (quarter keys)
  const uint8_t *x4 = &soul_board.key_pos[0][0], *row = &soul_board.key_pos[0][1],
                *w4 = &soul_board.key_pos[0][2];
  const uint32_t n = M_MIN(NUM_KEYS, SOUL_BOARD_MAX_KEYS);
#endif
  // Positions that were never filled in (every key at one spot) are no
  // positions: at least half the keys must sit apart
  uint32_t apart = 0;
  for (uint32_t i = 0; i < n; i++) {
    bool alone = w4[i * 3] != 0;
    for (uint32_t j = 0; alone && j < n; j++)
      alone = j == i || x4[j * 3] != x4[i * 3] || row[j * 3] != row[i * 3];
    apart += alone;
  }
  if (apart * 2 < n)
    return;
  memset(soul_nb_table, SOUL_NB_NONE, sizeof(soul_nb_table));
  if (soul_nb_build(soul_nb_table, n, x4, w4, row, 3))
    soul_nb = soul_nb_table;
#if SOUL_ECHO_ON
  memset(soul_echo_nb_table, SOUL_NB_NONE, sizeof(soul_echo_nb_table));
  if (soul_nb_build_reach(soul_echo_nb_table, n, x4, w4, row, 3,
                          SOUL_ECHO_REACH))
    soul_echo_nb = soul_echo_nb_table;
#endif
}
#else
static const soul_nb_t *const soul_nb = NULL;
#if SOUL_ECHO_ON
static const soul_nb_t *const soul_echo_nb = NULL;
#endif
static void soul_load_neighbours(void) {}
#endif

#if defined(SOUL_AT32_UNIVERSAL)
// Soul AT32 loads its wiring block in analog_init, after soul_init: the
// neighbour table is worked out again once the key positions are there
void soul_wiring_loaded(void) { soul_load_neighbours(); }
#endif

// The two keys of a Key Print pair or a SOCD pair (Null Bind on layer 0 of
// the current profile): pressed against each other on purpose
static bool soul_pair_exempt(uint8_t a, uint8_t b) {
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
    const uint8_t *pr = soul_settings->pairs[p];
    if ((pr[0] == a && pr[1] == b) || (pr[0] == b && pr[1] == a))
      return true;
  }
  const advanced_key_t *aks =
      eeconfig->profiles[eeconfig->current_profile].advanced_keys;
  for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++)
    if (aks[i].type == AK_TYPE_NULL_BIND && aks[i].layer == 0 &&
        ((aks[i].key == a && aks[i].null_bind.secondary_key == b) ||
         (aks[i].key == b && aks[i].null_bind.secondary_key == a)))
      return true;
  return false;
}

// The neighbour shadow: never between a pair or two movement keys (those are
// pressed together on purpose)
static bool soul_shadow_exempt(uint8_t a, uint8_t b) {
  return (soul_is_move(a) && soul_is_move(b)) || soul_pair_exempt(a, b);
}

static bool soul_shadow_profile_on(void) {
  return soul_settings->shadow[eeconfig->current_profile] == 1;
}

#if SOUL_ECHO_ON
// Echo Guard on in the current profile (and this build knows where its keys
// are)
static bool soul_echo_profile_on(void) {
  return soul_echo_nb &&
         !((soul_settings->echo_off >> eeconfig->current_profile) & 1u);
}

uint8_t soul_echo_min(uint32_t key, uint8_t firm, bool pressed,
                      uint32_t now_us) {
  if (!soul_echo_profile_on())
    return 0;
  return soul_echo_need(&soul_echo, &soul_shadow, soul_echo_nb, NUM_KEYS,
                        soul_pair_exempt, key, firm, pressed, now_us);
}

// The last key that fired while Echo Guard was watching it, for the
// misclick key
static struct {
  uint8_t key; // 255 = none
  uint32_t us;
} soul_echo_last = {255, 0};
#endif

// Per-key idle noise is sampled on about one scan in SOUL_NOISE_EVERY (a
// power of 2), a quarter of the keys each frame, which quarter picked at
// random so a wobble in step with the scan is still seen (2.10: it was 84
// instructions per key in every frame). Strokes and the deepest movement
// are followed in every scan.
#if !defined(SOUL_NOISE_EVERY)
#define SOUL_NOISE_EVERY 4
#endif
_Static_assert((SOUL_NOISE_EVERY & (SOUL_NOISE_EVERY - 1)) == 0,
               "SOUL_NOISE_EVERY: a power of 2");
static uint32_t soul_noise_rng = 0x9E3779B9u;
#if defined(MATRIX_QUIET_KEYS)
uint32_t soul_noise_phase; // (matrix.c samples the quiet keys)
// A key was fast enough in this scan to shadow a neighbour in the next one
static bool soul_scan_fast;
#else
static uint32_t soul_noise_phase;
#endif

void soul_scan_begin(uint32_t now_us) {
#if defined(MATRIX_QUIET_KEYS)
  // (r7: with no fast key there is no shadow, so no look at every key)
  soul_shadow_begin(&soul_shadow,
                    soul_scan_fast && soul_shadow_profile_on() ? soul_nb : NULL,
                    M_MIN((uint32_t)NUM_KEYS, analog_num_keys()),
                    soul_shadow_exempt, now_us);
  soul_scan_fast = false;
#else
  soul_shadow_begin(&soul_shadow, soul_shadow_profile_on() ? soul_nb : NULL,
                    NUM_KEYS, soul_shadow_exempt, now_us);
#endif
  uint32_t x = soul_noise_rng;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  soul_noise_rng = x;
  soul_noise_phase = x >> 28;
  soul_ev_scan_begin(now_us);
}

// The last two early fires (Intent Trigger, Ultra Click, Lowest point), for
// the misclick key
#define SOUL_MISCLICK_US 2000000u
static struct {
  uint8_t key;   // 255 = none
  bool lowest;   // fired in Lowest point mode
  uint32_t us;
} soul_early[2] = {{255, false, 0}, {255, false, 0}};
#if SOUL_EVENTS
// The last first press of any key (2.11, Proof Recorder): a misclick on a
// firm-point fire is marked in the event log (nothing learns from it)
static struct {
  uint8_t key; // 255 = none
  uint32_t us;
} soul_fire_last = {255, 0};
#endif
// Keys the shadow is holding back now (to count strokes, not scans)
static uint8_t soul_held_bits[(NUM_KEYS + 7) / 8];

void soul_scan_key(uint32_t key, uint16_t adc, uint8_t raw, bool was_pressed,
                   bool intent, uint32_t now_us) {
  const bool pressed = key_matrix[key].is_pressed;
  const intent_state_t *st = &intent_state[key];
#if defined(MATRIX_LIVE)
  // (a key with no speed of its own: its travel from scan to scan, on its
  // turn only)
  if (intent || !matrix_live_pass)
#endif
    soul_shadow_note(&soul_shadow, key, raw,
                     intent ? st->speed.last : SOUL_SPEED_UNKNOWN);
#if defined(MATRIX_QUIET_KEYS)
  soul_scan_fast |=
      soul_shadow.v[key] >= SOUL_SHADOW_RATIO * SOUL_SHADOW_FLOOR;
#endif
  if (SOUL_NOISE_MEASURED(key))
    soul_noise_feed_ex(&soul_noise[key], adc, raw, pressed, now_us,
#if defined(MATRIX_LIVE)
                       !matrix_live_pass &&
#endif
                       ((key + soul_noise_phase) & (SOUL_NOISE_EVERY - 1)) == 0);
  if (soul_lp_keys[key].near) {
    // Lowest point mode: a stroke ended without firing though it may have
    // been meant (the missed-it key's pick)
    soul_lp_keys[key].near = false;
    soul_live_near((uint8_t)key, now_us);
  }
  // The event log (2.10): why each stroke ended
  soul_ev_key(key, raw, pressed, was_pressed, intent, now_us);
#if SOUL_ECHO_ON
  // Echo Guard (2.11): this key's strikes, for its neighbours' next scan,
  // and what it did to this key (the speed the shadow just kept: Intent
  // Trigger's own, or the change since the last scan)
  soul_echo_note(&soul_echo, key, raw, soul_shadow.v[key], now_us);
  {
    const bool fired = pressed && !was_pressed;
    const bool active = intent && st->echo_min > 0;
    soul_echo_after(&soul_echo, key, fired, active, intent && st->echo_held,
                    raw, now_us);
    if (fired && active) {
      soul_echo_last.key = (uint8_t)key;
      soul_echo_last.us = now_us;
    }
  }
#endif
#if SOUL_EVENTS
  // (4.0: not a layer, menu or misclick key. The misclick key's own press,
  // and Fn's before it, took the place of the key it was pressed for, so
  // on the keyboard it never found one: only 0xB1 from the program did.)
  if (pressed && !was_pressed && !soul_plain_key(key)) {
    soul_fire_last.key = (uint8_t)key;
    soul_fire_last.us = now_us;
  }
#endif
  if (!intent)
    return;
  if (pressed && !was_pressed && soul_early_fire(st)) {
    soul_early[1] = soul_early[0];
    soul_early[0].key = (uint8_t)key;
    soul_early[0].lowest = SOUL_KEYS_LEARN();
    soul_early[0].us = now_us;
  }
  const bool held = st->held_back && soul_shadow_on(key);
  const uint8_t bit = (uint8_t)(1u << (key % 8));
  if (held && !(soul_held_bits[key / 8] & bit))
    soul_shadow.held_back++;
  if (held)
    soul_held_bits[key / 8] |= bit;
  else if (!pressed && st->phase == INTENT_IDLE && !st->fast)
    soul_held_bits[key / 8] &= (uint8_t)~bit;
}

// Intent speed limit the misclick key can raise a key's own setting to
#define SOUL_MISCLICK_SPEED_MAX 60

SOUL_COLD uint8_t soul_misclick(uint8_t key, uint8_t except, uint8_t *kind,
                      uint8_t *value) {
  *kind = 0;
  *value = 0;
#if defined(SOUL_NO_EXTRAS)
  return 255;
#endif
  // (4.0: or every key adjusts itself in this profile. Its keys play with
  // what they learned, so that is what the misclick key must teach: it
  // wrote the key's own speed limit, which such a key does not play with)
  bool lowest = SOUL_KEYS_LEARN();
#if SOUL_ECHO_ON
  if (key == 255) {
    // Echo Guard (2.11): the last key fired while a neighbour's strike was
    // fresh, if no key fired early after it: its echo depth a step deeper
    const uint32_t now = soul_now_us();
    const uint8_t ek = soul_echo_last.key;
    const bool newer = (soul_early[0].key >= NUM_KEYS ||
                        now - soul_early[0].us > SOUL_MISCLICK_US ||
                        now - soul_echo_last.us <= now - soul_early[0].us)
#if SOUL_EVENTS
                       // and no other key fired after it
                       && (soul_fire_last.key >= NUM_KEYS ||
                           now - soul_echo_last.us <= now - soul_fire_last.us)
#endif
        ;
    if (ek < NUM_KEYS && ek != except &&
        now - soul_echo_last.us <= SOUL_MISCLICK_US && newer) {
      soul_echo_last.key = 255; // marked once
#if SOUL_EVENTS
      if (soul_fire_last.key == ek)
        soul_fire_last.key = 255;
#endif
      if (soul_lp_frozen())
        return 255;
      if (soul_echo_misclick(&soul_echo, ek)) {
        soul_live_changed(ek, 1);
        *kind = 3;
        *value = soul_echo_depth(&soul_echo, ek);
        soul_ev_mark(ek, *kind, *value);
        return ek;
      }
    }
  }
#endif
  if (key == 255) {
    const uint32_t now = soul_now_us();
    uint32_t early_age = UINT32_MAX;
    for (uint32_t i = 0; i < 2 && key == 255; i++)
      if (soul_early[i].key < NUM_KEYS && soul_early[i].key != except &&
          now - soul_early[i].us <= SOUL_MISCLICK_US) {
        key = soul_early[i].key;
        lowest = soul_early[i].lowest;
        early_age = now - soul_early[i].us;
      }
#if SOUL_EVENTS
    // Proof Recorder (2.11): a key fired after that (at its firm point, or
    // a key without Intent Trigger): only marked in the event log, so the
    // trial rule can be judged on it; nothing learns from it (speed did not
    // make a firm-point press)
    const uint8_t fk = soul_fire_last.key;
    if (fk < NUM_KEYS && fk != except &&
        now - soul_fire_last.us <= SOUL_MISCLICK_US &&
        now - soul_fire_last.us < early_age) {
      soul_fire_last.key = 255; // marked once
#if !defined(SOUL_NO_LOWEST)
      // 4.0: unless that key learns its one point (every key adjusts itself,
      // no early press): the mark teaches it like any other
      if (soul_learn_all(eeconfig->current_profile) && !soul_plain_key(fk) &&
          !soul_intent_on(SOUL_KEY(fk))) {
        key = fk;
        lowest = true;
      } else
#endif
      {
        *kind = 4;
        soul_ev_mark(fk, *kind, 0);
        return fk;
      }
    }
#endif
    (void)early_age; // (builds without the event log)
    if (key == 255)
      return 255;
  }
  if (key >= NUM_KEYS)
    return 255;
  // Marked once: a second press of the misclick key does not mark it again
  for (uint32_t i = 0; i < 2; i++)
    if (soul_early[i].key == key)
      soul_early[i].key = 255;
#if SOUL_EVENTS
  if (soul_fire_last.key == key)
    soul_fire_last.key = 255;
#endif
  // Not while learning is locked (2.10; the key's own Intent speed too since
  // round 3, SYNTHESIS-FIXES #8)
  if (soul_lp_frozen())
    return 255;
  const soul_key_t *k = SOUL_KEY(key);
#if defined(SOUL_NO_LOWEST)
  // (nothing to teach a key without Intent Trigger)
  if (!soul_intent_on(k))
    return 255;
#endif
  if (lowest || !soul_intent_on(k)) {
    // Lowest point mode: one step up the speed ladder (saved with what it
    // learns)
    if (lp_mark_misclick(&soul_lp_keys[key], &soul_lp_learned[key]))
      soul_lp_dirty = true;
    soul_live_changed(key, 1); // the marked key flashes red
    *kind = 1;
    *value = soul_lp_learned[key].speed;
  } else {
    // The key's own Intent Trigger / Ultra Click: its speed limit one up
    soul_key_t nk = *k;
    if (nk.it_speed < SOUL_MISCLICK_SPEED_MAX)
      nk.it_speed++;
    if (memcmp(&nk, k, sizeof(nk)) != 0)
      SOUL_WRITE(keys[eeconfig->current_profile][key], &nk, sizeof(nk));
    soul_live_changed(key, 1);
    *kind = 2;
    *value = SOUL_KEY(key)->it_speed;
  }
  soul_ev_mark(key, *kind, *value);
  return key;
}

ROOM_COLD static void soul_load_pairs(void) {
  for (uint8_t p = 0; p < SOUL_NUM_PAIRS; p++)
    kp_set_pair(&soul_kp, p, soul_settings->pairs[p][0],
                soul_settings->pairs[p][1]);
}

#define SOUL_QSTOP_DEFAULT_MS 40
#define SOUL_QSTOP_MAX_MS 150
// A key has to be held this long before its let-go is a stop (a short tap
// barely moves you)
#define SOUL_QSTOP_HELD_US 80000u

// Lowest point mode and Quick Stop off everywhere, nothing learned yet
SOUL_COLD_AT32 ROOM_COLD static bool soul_lp_defaults(void) {
  bool ok = true;
  const uint8_t off[NUM_PROFILES] = {0};
  ok &= SOUL_WRITE(lowest, off, sizeof(off));
  ok &= SOUL_WRITE(qstop, off, sizeof(off));
  uint8_t ms[NUM_PROFILES];
  memset(ms, SOUL_QSTOP_DEFAULT_MS, sizeof(ms));
  ok &= SOUL_WRITE(qstop_ms, ms, sizeof(ms));
  soul_multi_t none[SOUL_NUM_MULTI];
  memset(none, 255, sizeof(none));
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    ok &= SOUL_WRITE(multi[p], none, sizeof(none));
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    lp_reset_key_as(&soul_lp_keys[i], &soul_lp_learned[i], !soul_is_home(i));
    ok &= SOUL_WRITE(learned[i], &soul_lp_learned[i], sizeof(lp_learned_t));
  }
#if !defined(SOUL_NO_LOWEST)
  ok &= soul_more_clear();
#endif
  return ok;
}

#if !defined(SOUL_NO_LOWEST)
// 4.0: what else each key learned (lp_more_t: its let-go distance, how deep
// it is pressed, how careful it is, what it has seen that was no press), in
// a block of its own at the very end of the settings space, so
// soul_settings_t keeps its layout and its version: two bytes that say the
// block was written (older firmware left 0xFF there), then per key a
// lp_more_t and one byte for always reading: how surely the key is pressed
// (intent_state_t.trust, matrix.c matrix_trust; 0 to TRUST_MOST, saved when
// the rest of the key's record is and never for itself). Firmware before
// 2.18 never looks at it.
// Where the settings leave no room for it (a settings space of 2 KB:
// soul-n32g and the movable N32G43x file) nothing of it is
// kept: those keys learn it again after every power-up (SOUL_MORE_KEPT, and
// 0xBB says so).
#define SOUL_MORE_MAGIC 0x344Du
#define SOUL_MORE_KEY (sizeof(lp_more_t) + 1u)
#define SOUL_MORE_SIZE (2u + NUM_KEYS * SOUL_MORE_KEY)
// (matrix.c TRUST_MOST)
#define SOUL_TRUST_MOST 160
#define SOUL_MORE_OFFSET ((uint32_t)(WL_VIRTUAL_SIZE - SOUL_MORE_SIZE) & ~3u)
enum {
  SOUL_MORE_KEPT = SOUL_SETTINGS_OFFSET + sizeof(soul_settings_t) + SOUL_MORE_SIZE + 3u <=
                   WL_VIRTUAL_SIZE
};
#if defined(SOUL_MORE_MUST_FIT)
_Static_assert(SOUL_MORE_KEPT, "what the keys learned (lp_more_t) runs into the Soul settings");
#endif

static const uint8_t *soul_more_saved(uint32_t key) {
  static const uint8_t none[SOUL_MORE_KEY];
  if (!SOUL_MORE_KEPT)
    return none;
  return &wl_cache[SOUL_MORE_OFFSET + 2u + key * SOUL_MORE_KEY];
}

// The block with nothing learned in it (the first start of 2.18, and with
// the defaults)
SOUL_COLD ROOM_COLD static bool soul_more_clear(void) {
  static const uint8_t zero[8 * SOUL_MORE_KEY];
  bool ok = true;
  if (!SOUL_MORE_KEPT)
    return true;
  for (uint32_t at = 2; at < SOUL_MORE_SIZE; at += sizeof(zero))
    ok &= wear_leveling_write(SOUL_MORE_OFFSET + at, zero,
                              M_MIN(sizeof(zero), SOUL_MORE_SIZE - at));
  const uint16_t magic = SOUL_MORE_MAGIC;
  return ok & wear_leveling_write(SOUL_MORE_OFFSET, &magic, 2);
}

// One key's part of it, if it differs from what is kept
static bool soul_more_save(uint32_t key, bool *wrote) {
  uint8_t rec[SOUL_MORE_KEY];
  if (!SOUL_MORE_KEPT)
    return true;
  memcpy(rec, &soul_lp_keys[key].more, sizeof(lp_more_t));
  if (memcmp(rec, soul_more_saved(key), sizeof(lp_more_t)) == 0)
    return true;
  rec[sizeof(lp_more_t)] = intent_state[key].trust;
  *wrote = true;
  return wear_leveling_write(
      SOUL_MORE_OFFSET + 2u + key * (uint32_t)SOUL_MORE_KEY, rec, sizeof(rec));
}
#endif

SOUL_COLD ROOM_COLD static void soul_lp_load(void) {
#if !defined(SOUL_NO_LOWEST)
  uint16_t magic = SOUL_MORE_MAGIC;
  if (SOUL_MORE_KEPT)
    memcpy(&magic, &wl_cache[SOUL_MORE_OFFSET], 2);
  if (magic != SOUL_MORE_MAGIC)
    soul_more_clear();
#endif
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    lp_learned_t l;
    // (sets the key's start step: home or reach)
    lp_reset_key_as(&soul_lp_keys[i], &l, !soul_is_home(i));
    soul_lp_learned[i] = soul_settings->learned[i];
#if !defined(SOUL_NO_LOWEST)
    const uint8_t *rec = soul_more_saved(i);
    lp_load(&soul_lp_keys[i], (const lp_more_t *)rec);
    intent_state[i].trust = (uint8_t)M_MIN(rec[sizeof(lp_more_t)], SOUL_TRUST_MOST);
#endif
  }
}

// Neighbour shadow on in every profile
ROOM_COLD static bool soul_shadow_defaults(void) {
  uint8_t on[NUM_PROFILES];
  memset(on, 1, sizeof(on));
  return SOUL_WRITE(shadow, on, sizeof(on));
}

// Room in the settings log for a whole reset or update in one transaction
#define SOUL_TX_BYTES (sizeof(soul_settings_t) + 256)

// Version 5 fields: learning on and untrimmed, full speed USB
static bool soul_v5_defaults(void) {
  // learn, reserved5a, usb_speed, reserved5, the switches and two_lanes sit together: all 0
  static const uint8_t zero[sizeof(soul_settings_t) -
                            offsetof(soul_settings_t, learn)];
  _Static_assert(offsetof(soul_settings_t, two_lanes) + 1 ==
                     sizeof(soul_settings_t),
                 "two_lanes is the last field");
  return SOUL_WRITE(learn, zero, sizeof(zero));
}

SOUL_COLD_AT32 ROOM_COLD bool soul_reset(void) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  bool ok = true;
  // All of it or nothing: a reset cut short by a power loss is left out at
  // the next start (and then redone, the magic being last)
  const bool tx = wear_leveling_begin(SOUL_TX_BYTES);
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      ok &= SOUL_WRITE(keys[p][i], &def, sizeof(def));
  soul_fill_default_pairs();
  ok &= SOUL_WRITE(pairs, default_pairs, sizeof(default_pairs));
  ok &= soul_lp_defaults();
  const uint8_t off = 0;
  ok &= SOUL_WRITE(reserved3, &off, 1);
  ok &= soul_shadow_defaults();
  ok &= soul_v5_defaults();
  const uint16_t size = sizeof(soul_settings_t);
  const uint16_t version = SOUL_SETTINGS_VERSION;
  const uint32_t magic = SOUL_MAGIC;
  ok &= SOUL_WRITE(size, &size, sizeof(size));
  ok &= SOUL_WRITE(version, &version, sizeof(version));
  // Magic last: a reset cut short by a power loss is redone at the next boot
  ok &= SOUL_WRITE(magic, &magic, sizeof(magic));
  if (tx)
    ok &= wear_leveling_commit();
  soul_load_pairs();
  return ok;
}

// Quick Stop and Multi-tap of the current profile start over before its
// tables change
SOUL_COLD ROOM_COLD static void soul_profile_changing(uint8_t profile) {
  if (profile == eeconfig->current_profile && soul_layout_reset())
    hid_send_reports();
}

#if SOUL_ECHO_ON || SOUL_EVENTS
// One bit per profile: give `to` the value in `bit`
static uint8_t soul_bit_set(uint8_t v, uint8_t to, uint8_t bit) {
  return (uint8_t)((v & ~(1u << to)) | (uint32_t)bit << to);
}
#endif

SOUL_COLD ROOM_COLD bool soul_profile_copy(uint8_t from, uint8_t to) {
  if (from >= NUM_PROFILES || to >= NUM_PROFILES)
    return false;
  if (from == to)
    return true;
  soul_profile_changing(to);
  bool ok = true;
  ok &= SOUL_WRITE(keys[to], soul_settings->keys[from],
                   sizeof(soul_settings->keys[from]));
  ok &= SOUL_WRITE(lowest[to], &soul_settings->lowest[from], 1);
  ok &= SOUL_WRITE(qstop[to], &soul_settings->qstop[from], 1);
  ok &= SOUL_WRITE(qstop_ms[to], &soul_settings->qstop_ms[from], 1);
  ok &= SOUL_WRITE(multi[to], soul_settings->multi[from],
                   sizeof(soul_settings->multi[from]));
  ok &= SOUL_WRITE(shadow[to], &soul_settings->shadow[from], 1);
  ok &= SOUL_WRITE(learn[to], &soul_settings->learn[from], 1);
  // Echo Guard off and the depth floor: a bit per profile each (2.11; r6:
  // copied too)
#if SOUL_ECHO_ON
  const uint8_t echo = soul_bit_set(soul_settings->echo_off, to,
                                    soul_settings->echo_off >> from & 1u);
  ok &= SOUL_WRITE(echo_off, &echo, 1);
#endif
#if SOUL_EVENTS
  const uint8_t floor = soul_bit_set(soul_settings->floor_on, to,
                                     soul_settings->floor_on >> from & 1u);
  ok &= SOUL_WRITE(floor_on, &floor, 1);
#endif
  return ok;
}

SOUL_COLD_AT32 ROOM_COLD bool soul_profile_reset(uint8_t profile) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  if (profile >= NUM_PROFILES)
    return false;
  soul_profile_changing(profile);
  bool ok = true;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    ok &= SOUL_WRITE(keys[profile][i], &def, sizeof(def));
  const uint8_t off = 0, ms = SOUL_QSTOP_DEFAULT_MS;
  ok &= SOUL_WRITE(lowest[profile], &off, 1);
  ok &= SOUL_WRITE(qstop[profile], &off, 1);
  ok &= SOUL_WRITE(qstop_ms[profile], &ms, 1);
  soul_multi_t none[SOUL_NUM_MULTI];
  memset(none, 255, sizeof(none));
  ok &= SOUL_WRITE(multi[profile], none, sizeof(none));
  const uint8_t on = 1;
  ok &= SOUL_WRITE(shadow[profile], &on, 1);
  ok &= SOUL_WRITE(learn[profile], &off, 1);
  // Echo Guard on, the depth floor off (r6: kept as they were)
#if SOUL_ECHO_ON
  const uint8_t echo = soul_bit_set(soul_settings->echo_off, profile, 0);
  ok &= SOUL_WRITE(echo_off, &echo, 1);
#endif
#if SOUL_EVENTS
  const uint8_t floor = soul_bit_set(soul_settings->floor_on, profile, 0);
  ok &= SOUL_WRITE(floor_on, &floor, 1);
#endif
  return ok;
}

// Least Intent Trigger speed (units/ms) and intent point: below them sensor
// noise at rest fires the key (speed 1 and point 1 gave 2,878 presses in
// 10 s nobody made). The intent point also stays 2 past the top dead zone.
#define SOUL_IT_SPEED_MIN 3
#define SOUL_IT_POINT_MIN 4
#define SOUL_IT_POINT_PAST_DZ 2
// The dead zones together never cover more of the travel than this
#define SOUL_DZ_MAX_SUM 200

/**
 * @brief Bring a key's settings into range (docs/PROTOCOL.md, "Value checks")
 *
 * Unknown flag bits dropped, Intent Trigger speed at least 3, intent point
 * at least 4 and 2 past the top dead zone.
 *
 * @param k Key settings, changed in place
 *
 * @return false (nothing changed) when the dead zones together cover more
 * than 200 of the 255 travel units
 */
ROOM_COLD static bool soul_key_fix(soul_key_t *k) {
  if ((uint32_t)k->top_dz + k->bottom_dz > SOUL_DZ_MAX_SUM)
    return false;
  k->flags &= SOUL_KEY_FLAGS;
  if (k->it_speed < SOUL_IT_SPEED_MIN)
    k->it_speed = SOUL_IT_SPEED_MIN;
  const uint32_t point =
      M_MAX(SOUL_IT_POINT_MIN, (uint32_t)k->top_dz + SOUL_IT_POINT_PAST_DZ);
  if (k->it_point < point)
    k->it_point = (uint8_t)point;
  return true;
}

/**
 * @brief Put right the stored values a damaged entry (a power loss in the
 * middle of a write on an older build) or an older configurator left out of
 * range, each on its own; nothing is written when all is well
 *
 * A key that reads all 0xFF (never written: top dead zone 255 would make it
 * dead) or whose dead zones cover the travel gets the default settings.
 *
 * @return None
 */
SOUL_COLD ROOM_COLD static void soul_repair(void) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  static const uint8_t erased[sizeof(soul_key_t)] = {0xFF, 0xFF, 0xFF,
                                                     0xFF, 0xFF, 0xFF};
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const soul_key_t *now = &soul_settings->keys[p][i];
      soul_key_t k = *now;
      if (memcmp(now, erased, sizeof(erased)) == 0 || !soul_key_fix(&k))
        k = def;
      if (memcmp(&k, now, sizeof(k)) != 0)
        SOUL_WRITE(keys[p][i], &k, sizeof(k));
    }

  // The bytes Tournament mode used (removed): 0, so a later use starts clean
  const uint8_t zero = 0;
  if (soul_settings->reserved3)
    SOUL_WRITE(reserved3, &zero, 1);
  if (soul_settings->reserved5a)
    SOUL_WRITE(reserved5a, &zero, 1);
  if (soul_settings->echo_off & (uint8_t)~((1u << NUM_PROFILES) - 1)) {
    // Echo Guard: bits for profiles this board does not have cleared (an
    // erased byte, 0xFF, was never written: on everywhere, the default)
    const uint8_t v = soul_settings->echo_off == 0xFF
                          ? 0
                          : soul_settings->echo_off &
                                (uint8_t)((1u << NUM_PROFILES) - 1);
    SOUL_WRITE(echo_off, &v, 1);
  }
  if (soul_settings->floor_on & (uint8_t)~((1u << NUM_PROFILES) - 1)) {
    // Depth floor: off where never written (0xFF), only real profiles
    const uint8_t v = soul_settings->floor_on == 0xFF
                          ? 0
                          : soul_settings->floor_on &
                                (uint8_t)((1u << NUM_PROFILES) - 1);
    SOUL_WRITE(floor_on, &v, 1);
  }
  if (soul_settings->floor_units > 128) {
    const uint8_t v = 0;
    SOUL_WRITE(floor_units, &v, 1);
  }
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    if (soul_settings->shadow[p] > 1) {
      // Not a value this firmware writes: back to the default (on)
      const uint8_t on = 1;
      SOUL_WRITE(shadow[p], &on, 1);
    }

#if !defined(SOUL_LEAN)
  for (uint32_t p = 0; p < NUM_PROFILES; p++) {
    // Unknown bits (2, 3) or a trim outside -4..+4: learning on, no trim
    // (bit 1, 4.0: every setting adjusts itself)
    const uint8_t v = soul_settings->learn[p];
    const int8_t trim = (int8_t)(v & 0xF0) >> 4;
    if ((v & 0x0C) || trim < -4 || trim > 4) {
      const uint8_t off = 0;
      SOUL_WRITE(learn[p], &off, 1);
    }
  }
  if (soul_settings->usb_speed > 1) {
    const uint8_t off = 0;
    SOUL_WRITE(usb_speed, &off, 1);
  }

#endif

  uint8_t pairs[SOUL_NUM_PAIRS][2];
  memcpy(pairs, soul_settings->pairs, sizeof(pairs));
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++)
    if ((pairs[p][0] >= NUM_KEYS || pairs[p][1] >= NUM_KEYS ||
         pairs[p][0] == pairs[p][1]) &&
        !(pairs[p][0] == 255 && pairs[p][1] == 255))
      pairs[p][0] = pairs[p][1] = 255;
  if (memcmp(pairs, soul_settings->pairs, sizeof(pairs)) != 0)
    SOUL_WRITE(pairs, pairs, sizeof(pairs));

  for (uint32_t p = 0; p < NUM_PROFILES; p++) {
    const uint8_t off = 0, ms = SOUL_QSTOP_DEFAULT_MS;
    const uint8_t bits = soul_settings->qstop[p] & ((1u << SOUL_NUM_PAIRS) - 1);
    if (soul_settings->lowest[p] > 1)
      SOUL_WRITE(lowest[p], &off, 1);
    if (soul_settings->qstop[p] != bits)
      SOUL_WRITE(qstop[p], &bits, 1);
    if (!soul_settings->qstop_ms[p] ||
        soul_settings->qstop_ms[p] > SOUL_QSTOP_MAX_MS)
      SOUL_WRITE(qstop_ms[p], &ms, 1);
    for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
      const soul_multi_t *m = &soul_settings->multi[p][i];
      if (m->key == 255 ||
          (m->key < NUM_KEYS && m->count >= 2 && m->count <= 8 &&
           m->gap_ms >= 5 && m->gap_ms <= 50))
        continue;
      const soul_multi_t none = {255, 255, 255};
      SOUL_WRITE(multi[p][i], &none, sizeof(none));
    }
  }

  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    // Older builds learned within wider bounds: pull those values in (an
    // erased entry, all 0xFF, goes back to the defaults)
    const lp_learned_t *l = &soul_settings->learned[i];
    lp_learned_t learned = *l;
    lp_clamp(&learned);
    if (l->speed == 0xFF && l->firm == 0xFF) {
      lp_key_t k;
      lp_reset_key_as(&k, &learned, !soul_is_home(i));
    }
    if (memcmp(&learned, l, sizeof(learned)) != 0)
      SOUL_WRITE(learned[i], &learned, sizeof(learned));
  }
}

// Settings sizes of older versions (each added fields after the last)
#define SOUL_V1_SIZE offsetof(soul_settings_t, lowest)
#define SOUL_V2_SIZE offsetof(soul_settings_t, reserved3)
#define SOUL_V3_SIZE offsetof(soul_settings_t, shadow)
#define SOUL_V4_SIZE offsetof(soul_settings_t, learn)

/**
 * @brief Update settings from an older firmware, keeping everything
 *
 * Version 1 (2.05 and older): Lowest point mode, Quick Stop, Multi-tap and
 * the learned values added (off / defaults). Version 2 or 3 (2.06, 2.07): the
 * learned speed limits become steps on the speed ladder (the step with the
 * same limit); version 4 has the steps already. Every version: neighbour
 * shadow added, on in every profile.
 *
 * All in one transaction: a power loss part way leaves the old settings as
 * they were, and the update runs again at the next start (2.07 wrote the size
 * before the version, and a cut between the two wiped every Soul setting:
 * review-207 finding 5). A 2.07 update cut that way (version 2 with the
 * version 3 size) is taken as version 2.
 *
 * @return true when the settings were updated
 */
SOUL_COLD_AT32 ROOM_COLD static bool soul_migrate(void) {
#if defined(EECONFIG_NO_MIGRATION) && defined(SOUL_ANY)
  // (there is no older version of these builds)
  return false;
#endif
  if (soul_settings->magic != SOUL_MAGIC)
    return false;
  const uint16_t version = soul_settings->version, size = soul_settings->size;
  uint32_t from = 0;
  if (version == 1 && size == SOUL_V1_SIZE)
    from = 1;
  else if (version == 2 && (size == SOUL_V2_SIZE || size == SOUL_V3_SIZE))
    from = 2;
  else if (version == 3 && size == SOUL_V3_SIZE)
    from = 3;
  else if (version == 4 && size == SOUL_V4_SIZE)
    from = 4;
  if (!from)
    return false;
  const bool tx = wear_leveling_begin(SOUL_TX_BYTES);
  if (from == 1) {
    soul_lp_defaults();
  } else if (from <= 3) {
    // Versions 2 and 3 saved speed limits; version 4 (2.08, 2.09) saves the
    // steps already (round 3, SYNTHESIS-FIXES #6: converting them again
    // loosened every learned key)
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      lp_learned_t l = soul_settings->learned[i];
      if (l.speed == 0xFF && l.firm == 0xFF)
        continue; // never written: soul_repair sets the defaults
      l.speed = lp_step_from_limit(l.speed);
      SOUL_WRITE(learned[i], &l, sizeof(l));
    }
  }
  if (from <= 3)
    soul_shadow_defaults();
  soul_v5_defaults();
  const uint16_t new_size = sizeof(soul_settings_t);
  const uint16_t new_version = SOUL_SETTINGS_VERSION;
  // (Without a transaction: version last, so a cut-short update is redone)
  SOUL_WRITE(size, &new_size, sizeof(new_size));
  SOUL_WRITE(version, &new_version, sizeof(new_version));
  if (tx)
    wear_leveling_commit();
  return true;
}

SOUL_COLD ROOM_COLD void soul_init(void) {
  soul_settings = (const soul_settings_t *)&wl_cache[SOUL_SETTINGS_OFFSET];
  kp_init(&soul_kp);
  soul_load_move();
  soul_migrate();
  if (soul_settings->magic != SOUL_MAGIC ||
      soul_settings->version != SOUL_SETTINGS_VERSION ||
      soul_settings->size != sizeof(soul_settings_t))
    soul_reset();
  soul_repair();
  soul_load_pairs();
  soul_lp_load();
  soul_load_neighbours();
  memset(&soul_shadow, 0, sizeof(soul_shadow));
#if SOUL_ECHO_ON
  soul_echo_reset(&soul_echo);
#endif
  for (uint32_t i = 0; i < SOUL_NOISE_KEYS; i++)
    soul_noise_reset(&soul_noise[i]);
  soul_live_init();
}

//--------------------------------------------------------------------+
// Lowest point mode
//--------------------------------------------------------------------+

bool soul_lowest_saved(void) {
#if defined(SOUL_NO_LOWEST)
  return false;
#endif
  return soul_settings->lowest[eeconfig->current_profile] == 1;
}

bool soul_lowest_on(void) {
  // The saved switch stays. Play waits until rest is trusted.
  return soul_lowest_saved() && soul_rest_trusted();
}

// Learned values are saved once the keys have been still this long, and at
// most this often, so the settings flash is written rarely and never while
// you are playing (a flash clean-up stops the keyboard for a moment)
#define LP_SAVE_IDLE_US 3000000u
#define LP_SAVE_EVERY_US 120000000u

// The automatic save writes at most this many keys per scan (2.10: all 68 at
// once held the scan up for 2-3 ms)
#define LP_SAVE_KEYS_PER_FRAME 4
_Static_assert(NUM_KEYS < 255, "the save counts keys in a byte");

/**
 * @brief Save what Lowest point mode learned for keys `*next` onwards
 *
 * @param next The next key to look at; moved on past what was written
 * @param most Keys to write at most
 *
 * @return Whether every write went well
 */
#if !defined(SOUL_LEAN)
SOUL_COLD static bool soul_lp_save_from(uint8_t *next, uint32_t most) {
  bool ok = true;
  for (uint32_t n = 0; *next < NUM_KEYS && n < most; (*next)++) {
    const uint32_t i = *next;
    bool wrote = false;
    if (memcmp(&soul_lp_learned[i], &soul_settings->learned[i],
               sizeof(lp_learned_t)) != 0) {
      ok &= SOUL_WRITE(learned[i], &soul_lp_learned[i], sizeof(lp_learned_t));
      wrote = true;
    }
#if !defined(SOUL_NO_LOWEST)
    ok &= soul_more_save(i, &wrote);
#endif
    n += wrote;
  }
  return ok;
}
#endif

bool soul_lp_save(void) {
#if defined(SOUL_NO_LOWEST)
  return true;
#endif
#if defined(SOUL_LEAN)
  bool ok = true;
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    if (memcmp(&soul_lp_learned[i], &soul_settings->learned[i],
               sizeof(lp_learned_t)) != 0)
      ok &= SOUL_WRITE(learned[i], &soul_lp_learned[i], sizeof(lp_learned_t));
#if !defined(SOUL_NO_LOWEST)
    bool wrote;
    ok &= soul_more_save(i, &wrote);
#endif
  }
  return ok;
#else
  uint8_t next = 0;
  return soul_lp_save_from(&next, NUM_KEYS);
#endif
}

SOUL_COLD void soul_lp_reset(uint8_t key) {
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (key == 255 || key == i) {
      lp_reset_key_as(&soul_lp_keys[i], &soul_lp_learned[i], !soul_is_home(i));
      // (and what Rapid Trigger + learned about the key)
      soul_rtp_forget(i);
    }
  soul_lp_dirty = true;
}

SOUL_COLD void soul_lp_task(uint32_t now_us, bool active) {
  static uint32_t last_active_us, last_save_us;
  // Latched once each wait is over, so a long wait cannot look short again
  // when the 32-bit microsecond clock wraps (every 71.6 min)
  static bool idle, may_save = true;
#if !defined(SOUL_LEAN)
  // The automatic save under way: the next key to save (NUM_KEYS = none)
  static uint8_t save_next = NUM_KEYS;
#endif
  // Called every scan: also keeps Key Print's recording time
  kp_tick(&soul_kp, now_us);
  if (!may_save && now_us - last_save_us >= LP_SAVE_EVERY_US)
    may_save = true;
  if (active) {
    // A key down or moving down fast
    last_active_us = now_us;
    idle = false;
    return;
  }
  if (!idle && now_us - last_active_us >= LP_SAVE_IDLE_US)
    idle = true;
#if !defined(SOUL_LEAN)
  if (save_next < NUM_KEYS) {
    // A few keys per scan (and none while playing: it waits)
    soul_lp_save_from(&save_next, LP_SAVE_KEYS_PER_FRAME);
    return;
  }
#endif
  if (!soul_lp_dirty || !idle || !may_save)
    return;
  may_save = false;
  last_save_us = now_us;
  soul_lp_dirty = false;
#if defined(SOUL_LEAN)
  // (a build short of flash: every key at once)
  soul_lp_save();
#else
  save_next = 0;
  soul_lp_save_from(&save_next, LP_SAVE_KEYS_PER_FRAME);
#endif
}
#if !defined(SOUL_NO_EXTRAS)
//--------------------------------------------------------------------+
// Quick Stop: let go of one key of a pair (A of A/D) after holding it, with
// the other one up, and the keyboard taps the other key for a moment, which
// stops you dead (the counter-strafe, done for you)
//--------------------------------------------------------------------+

static struct {
  bool on;
  uint8_t keycode;
  uint8_t tapped;   // the key whose keycode is being tapped
  uint8_t released; // the key that was let go
  uint32_t until_us;
} qs[SOUL_NUM_PAIRS];
static bool qs_down[SOUL_NUM_PAIRS][2];
static uint32_t qs_since[SOUL_NUM_PAIRS][2];
uint16_t soul_qstop_count;

/**
 * @brief End a Quick Stop tap now
 *
 * The tapped keycode is taken out of the report unless the layout holds it
 * (the key pressed for real, or the side a SOCD lets through).
 *
 * @param p Pair slot
 *
 * @return true if the report changed
 */
static bool soul_qstop_end(uint32_t p) {
  bool changed = false;
  if (qs[p].on) {
    if (!layout_keycode_held(qs[p].keycode))
      hid_keycode_remove(qs[p].keycode);
    qs[p].on = false;
    changed = true;
  }
  return changed;
}

static bool soul_qstop_reset(void) {
  bool changed = false;
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
    changed |= soul_qstop_end(p);
    qs_down[p][0] = qs_down[p][1] = false;
  }
  return changed;
}

static bool soul_qstop_task(void) {
  const uint8_t prof = eeconfig->current_profile;
  const uint8_t mask = soul_settings->qstop[prof];
  const uint32_t now = soul_now_us();
  bool changed = false;
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
    const uint8_t k[2] = {soul_settings->pairs[p][0], soul_settings->pairs[p][1]};
    // Ends after its time, or at once when the let-go key comes back down;
    // a tapped key you are now holding yourself stays down
    if (qs[p].on && ((int32_t)(now - qs[p].until_us) >= 0 ||
                     key_matrix[qs[p].released].is_pressed))
      changed |= soul_qstop_end(p);
    if (k[0] >= NUM_KEYS || k[1] >= NUM_KEYS) {
      qs_down[p][0] = qs_down[p][1] = false;
      continue;
    }
    bool down[2];
    for (uint32_t i = 0; i < 2; i++) {
      down[i] = key_matrix[k[i]].is_pressed;
      if (down[i] && !qs_down[p][i])
        qs_since[p][i] = now;
    }
    for (uint32_t i = 0; i < 2; i++) {
      const uint32_t o = 1 - i;
      if ((mask & (1u << p)) && !qs[p].on && qs_down[p][i] && !down[i] &&
          !down[o] && now - qs_since[p][i] >= SOUL_QSTOP_HELD_US &&
          layout_current_layer() == 0) {
        // What the other key sends, WASD swap included. A key with an
        // advanced key other than its SOCD (Null Bind) does not send its
        // keycode, so it gets no stop.
        const uint8_t ak = layout_advanced_key_type(0, k[o]);
        const uint8_t kc = layout_key_output(k[o]);
        if ((ak == AK_TYPE_NONE || ak == AK_TYPE_NULL_BIND) &&
            KC_A <= kc && kc <= KC_RIGHT_GUI) {
          uint32_t ms = soul_settings->qstop_ms[prof];
          ms = ms ? M_MIN(ms, SOUL_QSTOP_MAX_MS) : SOUL_QSTOP_DEFAULT_MS;
          hid_keycode_add(kc);
          qs[p].on = true;
          qs[p].keycode = kc;
          qs[p].tapped = k[o];
          qs[p].released = k[i];
          qs[p].until_us = now + ms * 1000u;
          soul_qstop_count++;
          changed = true;
        }
      }
    }
    qs_down[p][0] = down[0];
    qs_down[p][1] = down[1];
  }
  return changed;
}

//--------------------------------------------------------------------+
// Multi-tap: one press of the key sends it several times (picking up loot).
// The key's own press is the first; the extra ones follow `gap_ms` apart
// whether the key is still held or not, and it ends as the key really is.
// Only plain keys: a key with an advanced key on the base layer (a SOCD pair
// key, Dynamic Keystroke, ...) gets no Multi-tap.
//--------------------------------------------------------------------+

static struct {
  bool on;
  bool down;     // what this sends now
  uint8_t key;
  uint8_t keycode;
  uint8_t left;  // changes still to send (an up and a down per extra press)
  uint8_t gap_ms;
  uint32_t next_us;
} mt[SOUL_NUM_MULTI];
static bool mt_was[SOUL_NUM_MULTI];

/**
 * @brief End a Multi-tap now, leaving its keycode as the layout has it
 *
 * @param i Multi-tap slot
 *
 * @return true if the report changed
 */
static bool soul_multi_end(uint32_t i) {
  if (!mt[i].on)
    return false;
  if (layout_keycode_held(mt[i].keycode)) {
    if (!mt[i].down)
      hid_keycode_add(mt[i].keycode);
  } else if (mt[i].down)
    hid_keycode_remove(mt[i].keycode);
  mt[i].on = false;
  return true;
}

ROOM_COLD static bool soul_multi_reset(void) {
  bool changed = false;
  for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
    changed |= soul_multi_end(i);
    // A key held now needs a new press to start one
    mt_was[i] = true;
  }
  return changed;
}

static bool soul_multi_task(void) {
  const uint8_t prof = eeconfig->current_profile;
  const uint32_t now = soul_now_us();
  bool changed = false;
  for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
    const soul_multi_t *m = &soul_settings->multi[prof][i];
    const bool used = m->key < NUM_KEYS && m->count >= 2 && m->count <= 8;
    const bool pressed = used && key_matrix[m->key].is_pressed;
    if (mt[i].on && (int32_t)(now - mt[i].next_us) >= 0) {
      if (mt[i].left) {
        mt[i].down = !mt[i].down;
        if (mt[i].down)
          hid_keycode_add(mt[i].keycode);
        else
          hid_keycode_remove(mt[i].keycode);
        mt[i].left--;
        mt[i].next_us = now + mt[i].gap_ms * 1000u;
        changed = true;
      } else
        // Done: leave the key as it really is
        changed |= soul_multi_end(i);
    }
    if (used && pressed && !mt_was[i] && !mt[i].on &&
        layout_current_layer() == 0 &&
        layout_advanced_key_type(0, m->key) == AK_TYPE_NONE) {
      // The keycode the layout registered for this press (WASD swap
      // included); none when the press was not taken (key lock, gamepad)
      const uint8_t kc = layout_active_keycode(m->key);
      if (KC_A <= kc && kc <= KC_RIGHT_GUI) {
        mt[i].on = true;
        mt[i].down = true; // the key's own press
        mt[i].key = m->key;
        mt[i].keycode = kc;
        mt[i].left = (uint8_t)((m->count - 1) * 2);
        mt[i].gap_ms = (uint8_t)M_MIN(M_MAX(m->gap_ms, 5), 50);
        mt[i].next_us = now + mt[i].gap_ms * 1000u;
      }
    }
    mt_was[i] = pressed;
  }
  return changed;
}

SOUL_COLD ROOM_COLD bool soul_layout_reset(void) {
  bool changed = soul_qstop_reset();
  changed |= soul_multi_reset();
  return changed;
}
#else
bool soul_layout_reset(void) { return false; }
#define soul_qstop_reset() false
#define soul_qstop_task() false
#define soul_multi_task() false
#endif

// 0xB0's switch; quiet: the new profile's number key does not light up
static bool soul_select_profile(uint8_t profile, bool quiet) {
  const uint8_t was = eeconfig->current_profile;
  if (!layout_select_profile(profile))
    return false;
  if (quiet && profile != was)
    soul_live_quiet();
  return true;
}

// A profile switch from the program (0xB0) that came while a key was down:
// done once every key is up, or after SOUL_PENDING_MS (255 = none). A game
// watcher switching on alt-tab then never drops the W you hold (2.10).
// + SOUL_PENDING_QUIET: a quiet one (r9).
#if SOUL_PROFILE_WAIT
#define SOUL_PENDING_MS 2000u
#define SOUL_PENDING_QUIET 0x80u
static uint8_t soul_pending_profile = 255;
static uint32_t soul_pending_since;

static bool soul_any_key_down(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (key_matrix[i].is_pressed)
      return true;
  return false;
}

// The user picked a profile on the keyboard: that is newer than any switch
// the program left waiting (r6: the waiting switch came after it and undid
// it)
void soul_profile_cancel_pending(void) { soul_pending_profile = 255; }

static bool soul_pending_task(void) {
  if (soul_pending_profile == 255 ||
      (soul_any_key_down() &&
       timer_elapsed(soul_pending_since) < SOUL_PENDING_MS))
    return false;
  const uint8_t p = soul_pending_profile;
  soul_pending_profile = 255;
  soul_select_profile(p & (uint8_t)~SOUL_PENDING_QUIET, p & SOUL_PENDING_QUIET);
  return true;
}
#else
#define soul_pending_task() false
#endif

#if defined(MATRIX_REPORT_FIRST)
bool soul_layout_idle(void) {
  // Whether soul_layout_task has nothing that could belong into the report
  // of the change just made: no Quick Stop in this profile, no Multi-tap key
  const uint8_t prof = eeconfig->current_profile;
  uint32_t busy = soul_settings->qstop[prof];
  for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++)
    busy |= qs[p].on;
  for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++)
    busy |= mt[i].on | (soul_settings->multi[prof][i].key < NUM_KEYS);
#if !defined(soul_pending_task)
  busy |= soul_pending_profile != 255;
#endif
  return !busy;
}
#endif

bool soul_layout_task(void) {
  const bool switched = soul_pending_task();
  bool changed = soul_qstop_task();
  changed |= soul_multi_task();
  return changed || switched;
}

//--------------------------------------------------------------------+
// Commands
//--------------------------------------------------------------------+

enum {
  SOUL_CMD_INFO = 0xC0,
  SOUL_CMD_GET_KEYS,
  SOUL_CMD_SET_KEYS,
  SOUL_CMD_KEY_PRINT,
  SOUL_CMD_KP_STATS,
  SOUL_CMD_KP_SUGGEST,
  SOUL_CMD_KP_APPLY,
  SOUL_CMD_PAIRS,
  SOUL_CMD_RESET,
  SOUL_CMD_APPLY_SOCD,
  SOUL_CMD_LIVE,
  SOUL_CMD_SOCD_STATE,
  SOUL_CMD_SOCD_SET,
  SOUL_CMD_SOCD_LIST,
  SOUL_CMD_BOARD,
  SOUL_CMD_LP_GET,   // 0xCF
  SOUL_CMD_LP_SET,   // 0xD0
  SOUL_CMD_LP_RESET, // 0xD1
  SOUL_CMD_QSTOP,    // 0xD2
  SOUL_CMD_UNFIRED,  // 0xD3
  SOUL_CMD_MULTI,    // 0xD4
  SOUL_CMD_WAS_TOURNAMENT, // 0xD5 (removed: always answers off)
  SOUL_CMD_NOISE,      // 0xD6 (2.08)
  SOUL_CMD_MISCLICK = 0xB1, // (2.08)
  SOUL_CMD_SHADOW = 0xB2,   // (2.08)
  SOUL_CMD_STATS = 0xB3,    // (2.10)
  SOUL_CMD_LEARN = 0xB5,    // (2.10, src/soul_live.c)
  SOUL_CMD_EVENTS = 0xB4,   // (2.10)
  SOUL_CMD_SNAPSHOT = 0xB6, // (2.10)
  SOUL_CMD_ECHO = 0xB8,     // (2.11)
  SOUL_CMD_PROOF = 0xB9,    // (2.11, src/soul_events.c)
  SOUL_CMD_LP_MORE = 0xBB,  // (4.0)
};

// Switch the active profile (2.08; used by the app's game watcher)
#define SOUL_CMD_SET_PROFILE 0xB0
// USB speed: full speed (1000 Hz) or the high-speed PHY (8000 Hz) on boards
// that have one (2.10, include/soul_usb.h)
#define SOUL_CMD_USB_SPEED 0xB7
// (0xBA and 0xBB are free; 0xBF is Rapid Trigger +, include/soul_plus.h)
#define SOUL_CMD_LANES 0xBC // (round 8, src/soul_lanes.c)
#define SOUL_CMD_TRAVEL 0xBD // (3.0, src/matrix.c)
// What the keys on the Keys page can do in this build (3.0): byte 1 = 1,
// macros play to their end after a tap, and a transparent key keeps the
// SOCD pair, tap-hold and so on of the layer below
#define SOUL_CMD_KEYS 0xBE
#define NOISE_PER_PACKET 7

#define UNFIRED_PER_PACKET 15

#define LP_PER_PACKET 8

#define BOARD_PER_PACKET 56

#define KEYS_PER_PACKET 10
#define STATS_PER_PACKET 6
#define SUGGEST_PER_PACKET 6
#define LIVE_PER_PACKET 31

static void put16(uint8_t *p, uint32_t v) {
  v = v > 0xFFFF ? 0xFFFF : v;
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

#if SOUL_ECHO_ON
static void put32(uint8_t *p, uint32_t v) {
  put16(p, v & 0xFFFFu);
  put16(p + 2, v >> 16);
}
#endif

//--------------------------------------------------------------------+
// SOCD = libhmk Null Bind on the base layer
//--------------------------------------------------------------------+

// SOCD priorities as the app sends them (0-2 are also Key Print's advice)
enum {
  SOCD_OFF = 0,
  SOCD_LAST = 1,   // last input wins
  SOCD_DEEPER = 2, // the key pressed further wins
  SOCD_FIRST = 3,  // the first key of the pair always wins
  SOCD_SECOND = 4, // the second key of the pair always wins
  SOCD_NEUTRAL = 5, // both pressed = neither
  SOCD_OTHER = 6,  // (state only) a behaviour this app does not offer
};

// Results of a SOCD write
enum {
  SOCD_OK = 0,
  SOCD_IN_OTHER_PAIR = 1, // a key is already in another SOCD pair
  SOCD_IN_OTHER_AK = 2,   // a key already has another advanced key
  SOCD_NO_SLOT = 3,       // every advanced key slot is in use
  SOCD_BAD = 4,
};

static uint8_t socd_from_behavior(uint8_t behavior) {
  switch (behavior) {
  case NB_BEHAVIOR_LAST:
    return SOCD_LAST;
  case NB_BEHAVIOR_DISTANCE:
    return SOCD_DEEPER;
  case NB_BEHAVIOR_PRIMARY:
    return SOCD_FIRST;
  case NB_BEHAVIOR_SECONDARY:
    return SOCD_SECOND;
  case NB_BEHAVIOR_NEUTRAL:
    return SOCD_NEUTRAL;
  default:
    return SOCD_OTHER;
  }
}

static uint8_t socd_to_behavior(uint8_t mode) {
  return mode == SOCD_DEEPER    ? NB_BEHAVIOR_DISTANCE
         : mode == SOCD_FIRST   ? NB_BEHAVIOR_PRIMARY
         : mode == SOCD_SECOND  ? NB_BEHAVIOR_SECONDARY
         : mode == SOCD_NEUTRAL ? NB_BEHAVIOR_NEUTRAL
                                : NB_BEHAVIOR_LAST;
}

static bool ak_uses(const advanced_key_t *ak, uint8_t key) {
  return ak->key == key ||
         (ak->type == AK_TYPE_NULL_BIND && ak->null_bind.secondary_key == key);
}

static bool ak_is_pair(const advanced_key_t *ak, uint8_t a, uint8_t b) {
  return ak->type == AK_TYPE_NULL_BIND && ak->layer == 0 &&
         ((ak->key == a && ak->null_bind.secondary_key == b) ||
          (ak->key == b && ak->null_bind.secondary_key == a));
}

// Write (or with SOCD_OFF remove) the SOCD for keys a and b in a profile. The
// first key is the Null Bind's primary key. A key can only be in one advanced
// key per layer: with `replace` other SOCD pairs using a or b are removed,
// else they are reported in `clash` and nothing changes. Other advanced keys
// (tap-hold, macros...) on a or b are never touched.
SOUL_COLD ROOM_COLD static uint8_t soul_write_socd(uint8_t profile, uint8_t a,
                                                   uint8_t b, uint8_t mode,
                                                   bool replace,
                                                   uint8_t clash[2]) {
  if (profile >= NUM_PROFILES || a >= NUM_KEYS || b >= NUM_KEYS || a == b ||
      mode > SOCD_NEUTRAL)
    return SOCD_BAD;
  const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
  uint32_t idx = NUM_ADVANCED_KEYS, free_idx = NUM_ADVANCED_KEYS;
  uint32_t n_remove = 0;
  uint8_t remove[NUM_ADVANCED_KEYS];
  for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++) {
    const advanced_key_t *ak = &aks[i];
    if (ak->type == AK_TYPE_NONE) {
      if (free_idx == NUM_ADVANCED_KEYS)
        free_idx = i;
      continue;
    }
    if (ak_is_pair(ak, a, b)) {
      idx = i;
      continue;
    }
    // Removing a pair never touches anything else
    if (mode == SOCD_OFF || ak->layer != 0 ||
        !(ak_uses(ak, a) || ak_uses(ak, b)))
      continue;
    if (ak->type != AK_TYPE_NULL_BIND) {
      clash[0] = ak->key;
      clash[1] = 255;
      return SOCD_IN_OTHER_AK;
    }
    if (!replace) {
      clash[0] = ak->key;
      clash[1] = ak->null_bind.secondary_key;
      return SOCD_IN_OTHER_PAIR;
    }
    remove[n_remove++] = (uint8_t)i;
  }
  if (mode != SOCD_OFF && idx == NUM_ADVANCED_KEYS) {
    idx = free_idx;
    if (idx == NUM_ADVANCED_KEYS && n_remove)
      idx = remove[--n_remove]; // reuse a slot we are clearing anyway
    if (idx == NUM_ADVANCED_KEYS)
      return SOCD_NO_SLOT;
  }

  const bool current = profile == eeconfig->current_profile;
  if (current)
    advanced_key_clear();
  bool ok = true;
  advanced_key_t ak;
  memset(&ak, 0, sizeof(ak));
  for (uint32_t i = 0; i < n_remove; i++)
    ok &= EECONFIG_WRITE_N(profiles[profile].advanced_keys[remove[i]], &ak,
                           sizeof(ak));
  if (idx < NUM_ADVANCED_KEYS) {
    if (mode != SOCD_OFF) {
      ak.layer = 0;
      ak.key = a;
      ak.type = AK_TYPE_NULL_BIND;
      ak.null_bind.secondary_key = b;
      ak.null_bind.behavior = socd_to_behavior(mode);
      ak.null_bind.bottom_out_point = 0;
    }
    ok &= EECONFIG_WRITE_N(profiles[profile].advanced_keys[idx], &ak,
                           sizeof(ak));
  }
  if (current)
    layout_load_advanced_keys();
  return ok ? SOCD_OK : SOCD_BAD;
}

// SOCD for a Key Print pair slot, from Key Print's advice or a given mode
static bool soul_apply_socd(uint8_t profile, uint8_t slot, uint8_t mode,
                            uint8_t *written) {
  if (profile >= NUM_PROFILES || slot >= SOUL_NUM_PAIRS)
    return false;
  if (mode == KP_SOCD_UNKNOWN) {
    mode = kp_pair_socd(&soul_kp.pairs[slot]);
    if (mode == KP_SOCD_UNKNOWN)
      return false; // not enough recorded yet
  }
  uint8_t clash[2];
  if (soul_write_socd(profile, soul_settings->pairs[slot][0],
                      soul_settings->pairs[slot][1], mode, false,
                      clash) != SOCD_OK)
    return false;
  *written = mode;
  return true;
}

SOUL_COLD ROOM_COLD bool soul_command(const uint8_t *in, uint8_t *out,
                                      bool *handled) {
  *handled = true;
  switch (in[0]) {
  case SOUL_CMD_INFO: {
    // [1..4] "SOUL" [5] settings version [6] keys [7] profiles [8] pairs
    // [9] Key Print running [10..13] Key Print seconds [14..15] bump guard
    // trips [16] bump guard active [17] Ultra Click point [18..19] travel um
    memcpy(&out[1], "SOUL", 4);
    out[5] = SOUL_SETTINGS_VERSION;
    out[6] = NUM_KEYS;
    out[7] = NUM_PROFILES;
    out[8] = SOUL_NUM_PAIRS;
    out[9] = soul_kp.running;
    // (kept in ms by kp_tick: does not wrap like the microsecond clock)
    kp_tick(&soul_kp, soul_now_us());
    const uint32_t secs = kp_elapsed_s(&soul_kp);
    memcpy(&out[10], &secs, 4);
    put16(&out[14], soul_bump.trips);
    out[16] = soul_bump.active;
    out[17] = soul_points.ultra;
    put16(&out[18], soul_travel_um());
    // [20] 1 = generic V1 build whose keys come from the board block (0xCE),
    // 2 = Soul AT32, wiring from the key finder (0xD8..0xDF)
#if defined(SOUL_AT32_UNIVERSAL)
    out[20] = 2;
#elif defined(SOUL_BOARD_BLOCK)
    out[20] = 1;
#else
    out[20] = 0;
#endif
    // [21] 1 = Lowest point mode (0xCF..0xD1)
#if defined(SOUL_NO_LOWEST)
    out[21] = 0;
#else
    out[21] = 1;
#endif
    // [22] 1 = firmware 2.07 or newer [23] 0 (was the Tournament mode
    // flags, removed)
    out[22] = 1;
    // [24] 1 = firmware 2.08 or newer: neighbour shadow (0xB2), misclick key
    // and 0xB1, per-key noise (0xD6), the speed ladder in 0xCF; 2 = 2.09 or
    // newer (the hold guard); 3 = 2.10 or newer (live learning 0xB5, STATS
    // 0xB3, events 0xB4/0xB6, USB speed 0xB7: each still refused on a
    // build without it); 4 = 2.11 or newer (Echo Guard 0xB8, refused on a
    // build without it: see [27]); 5 = 2.12 or newer (counter-strafe fields in PAIRS, Auto optimise that keeps the Intent
    // speed at the default or stricter); 6 = 2.13 or newer (the actuation and
    // Rapid Trigger keys, 0xB5 answer byte [7]; STATS bytes [22] and [23]);
    // 7 = 2.14 or newer (no Tournament mode); 8 = 2.15. build.py gives it from
    // the version (tools/fwversions.py), so nothing to change here
    out[24] = SOUL_INFO_REV;
#if defined(SOUL_AT32_VENDOR) && !defined(SOUL_AT32_UNIVERSAL)
    // [25] a fixed board behind a maker's updater: which one
    // (include/soul_vendor.h: 3 = NuPhy); LEAVE 0xD7 takes it back there.
    // The key finder builds tell theirs in 0xD8 INFO.
    out[25] = SOUL_AT32_VENDOR;
#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
    // [26] 1 = armed: a reset now lands in NuPhy's updater (USB not yet up
    // for 3 s), 0 = the next start runs Soul
    out[26] = soul_nuphy_armed() ? 1 : 0;
#endif
#endif
    // [27] 1 = Echo Guard in this build (2.11)
    out[27] = SOUL_ECHO_ON;
    // [28] 1 = the Proof Recorder (0xB9, the trial bit in 0xB4 events) and
    // the depth floor in this build (2.11; builds with the event log)
    out[28] = SOUL_EVENTS ? 1 : 0;
    // [29] 1 = the switches can be picked (0xBD)
    out[29] = 1;
    // [30] 1 = Rapid Trigger + in this build (4.0, 0xBF) [31] keys that can
    // have it at once
    out[30] = SOUL_RTP_ON;
    out[31] = SOUL_RTP_ON ? SOUL_RTP_SLOTS : 0;
    soul_left_out(out);
    return true;
  }
  case SOUL_CMD_TRAVEL:
    return matrix_travel_command(in, out);
#if SOUL_ECHO_ON
  case SOUL_CMD_ECHO: {
    // in [1] profile [2] 0 get / 1 set / 2 forget what the misclick and
    // missed-it keys taught it [3] (set) 0 off / 1 on; out [1] bit per
    // profile where it is on [2..5] strokes held back since power-up [6..9]
    // of those, pressed on through the echo depth [10..11] held back and
    // pressed again soon [12] 1 = this build knows its key positions (0 = it
    // never acts) [13] default echo depth (travel units) [14] keys whose
    // depth was changed [15] window (ms) [16] the lag (ms)
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES || in[2] > 2 || (in[2] == 1 && in[3] > 1))
      return false;
    if (in[2] == 1) {
      const uint8_t bit = (uint8_t)(1u << profile);
      const uint8_t v = in[3] ? (uint8_t)(soul_settings->echo_off & ~bit)
                              : (uint8_t)(soul_settings->echo_off | bit);
      if (v != soul_settings->echo_off && !SOUL_WRITE(echo_off, &v, 1))
        return false;
    } else if (in[2] == 2) {
      memset(soul_echo.depth, 0, sizeof(soul_echo.depth));
    }
    out[1] = (uint8_t)(~soul_settings->echo_off & ((1u << NUM_PROFILES) - 1));
    put32(&out[2], soul_echo.caught);
    put32(&out[6], soul_echo.passed);
    put16(&out[10], soul_echo.retries);
    out[12] = soul_echo_nb != NULL;
    out[13] = (uint8_t)SOUL_ECHO_DEPTH;
    uint8_t changed = 0;
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      changed += soul_echo.depth[i] != 0 && soul_echo.depth[i] != SOUL_ECHO_DEPTH;
    out[14] = changed;
    out[15] = (uint8_t)(SOUL_ECHO_US / 1000u);
    out[16] = (uint8_t)(SOUL_ECHO_LAG_US / 1000u);
    return true;
  }
#endif
#if SOUL_STATS
  case SOUL_CMD_STATS: {
    // Read only; the last whole 1 s window (all 0 until the first one ends;
    // refused on a build without the counters).
    // out [1..4] main-loop passes per second [5..8] full matrix scans per
    // second [9..10] columns worked on per pass, average x10 [11..12] host
    // wait, average us (key report in the endpoint until the host took it)
    // [13..14] host wait, most us [15..16] reports that waited more than 1.5
    // poll intervals [17..18] scan to report, average us (the column read
    // that saw a change until its report went in the endpoint) [19] 1 =
    // high-speed USB. Little-endian.
    memcpy(&out[1], &st_out.passes, 4);
    memcpy(&out[5], &st_out.frames, 4);
    put16(&out[9], st_out.columns10);
    put16(&out[11], st_out.wait_avg);
    put16(&out[13], st_out.wait_max);
    put16(&out[15], st_out.missed);
    put16(&out[17], st_out.s2r_avg);
    out[19] = soul_usb_high_speed() ? 1 : 0;
    // [20..21] times the key scan stopped and was started again since
    // power-up (2.10; 0 on boards without the check)
#if defined(ANALOG_HAS_HEALTH)
    put16(&out[20], (uint16_t)M_MIN(analog_fault_count(), 0xFFFFu));
#endif
    // [22] the polling rate in effect, in thousands of reports a second
    // (r6; 0 before) [23] bit 0: the host wait is timed in the USB
    // interrupt (r6; older Soul AT32 timed it a whole scan late)
    out[22] = soul_usb_poll_khz();
    out[23] = SOUL_STATS_KB_IRQ ? 1 : 0;
    // [24..25] scan to report, most us [26..27] key changes that average is
    // from (r7; bit 1 of [23] says they are there)
    out[23] |= 2;
    put16(&out[24], st_out.s2r_max);
    put16(&out[26], st_out.s2r_n);
#if defined(MATRIX_LIVE)
    // [28..29] live read: time between two readings of a moving or held key,
    // average us (0 = no key was) [30..31] such readings (bit 2 of [23])
    out[23] |= 4;
    put16(&out[28], st_out.live_avg);
    put16(&out[30], st_out.live_n);
#endif
#if defined(ANALOG_HAS_SCAN_STATE)
    // [32..39] how the keys are read (3.0, analog_api.h; bit 3 of [23])
    out[23] |= 8;
    analog_scan_state(&out[32]);
#endif
    return true;
  }
#endif
#if !defined(SOUL_NO_EXTRAS)
  case SOUL_CMD_MISCLICK: {
    // in [1] key, or 255 = the last key that fired early in the last 2 s;
    // out [1] key changed (255 = none) [2] what: 0 nothing, 1 Lowest point
    // step, 2 the key's own Intent speed limit, 3 Echo Guard depth (2.11),
    // 4 marked in the event log only (a firm-point fire, 2.11) [3] its new
    // value
    if (in[1] != 255 && in[1] >= NUM_KEYS)
      return false;
    out[1] = soul_misclick(in[1], 255, &out[2], &out[3]);
    return true;
  }
#endif
  case SOUL_CMD_LEARN:
    return soul_live_command(in, out);
#if SOUL_EVENTS
  case SOUL_CMD_EVENTS:
  case SOUL_CMD_SNAPSHOT:
    // The event log and the traces of early fires (2.10, soul_events.c)
    return soul_ev_command(in, out);
  case SOUL_CMD_PROOF: {
    // The Proof Recorder's counts and trial floor (2.11, soul_events.c).
    // Op 3 here: the depth floor switch, in [2] profile [3] 0 off / 1 on [4]
    // units (0 = SOUL_TRIAL_FLOOR, at most 128); saved; replies as op 0
    if (in[1] != 3)
      return soul_proof_command(in, out);
    if (in[2] >= NUM_PROFILES || in[3] > 1 || in[4] > 128)
      return false;
    const uint8_t bit = (uint8_t)(1u << in[2]);
    const uint8_t on = in[3] ? (uint8_t)(soul_settings->floor_on | bit)
                             : (uint8_t)(soul_settings->floor_on & ~bit);
    if (on != soul_settings->floor_on && !SOUL_WRITE(floor_on, &on, 1))
      return false;
    if (in[3] && in[4] != soul_settings->floor_units &&
        !SOUL_WRITE(floor_units, &in[4], 1))
      return false;
    static const uint8_t get[2] = {SOUL_CMD_PROOF, 0};
    return soul_proof_command(get, out);
  }
#endif
#if !defined(SOUL_NO_NEIGHBOURS)
  case SOUL_CMD_SHADOW: {
    // in [1] profile [2] 0 get / 1 set [3] 0 off / 1 on; out [1] bit per
    // profile where it is on [2..3] early fires held back since power-up
    // [4] 1 = this build knows its key positions (0 = it never acts)
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES || in[2] > 1 || (in[2] == 1 && in[3] > 1))
      return false;
    if (in[2] == 1 && !SOUL_WRITE(shadow[profile], &in[3], 1))
      return false;
    uint8_t bits = 0;
    for (uint32_t p = 0; p < NUM_PROFILES; p++)
      if (soul_settings->shadow[p] == 1)
        bits |= (uint8_t)(1u << p);
    out[1] = bits;
    put16(&out[2], soul_shadow.held_back);
    out[4] = soul_nb != NULL;
    return true;
  }
#endif
  case SOUL_CMD_NOISE: {
    // in [1] 0 = read from key [2], 1 = start a new idle measurement, 2 =
    // stop "Check my keys" (r9; OK also when it does not run);
    // out [1] keys in packet (up to 7), then per key: rest (u16), bottom-out
    // (u16), idle peak-to-peak (ADC counts), idle standard deviation x10,
    // deepest travel of a movement that did not press the key, 0
    if (in[1] > 2 || (!in[1] && in[2] >= NUM_KEYS))
      return false;
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
    // "Check my keys" starts with 1: its press step then sets every key's
    // bottom, also lower than before (2.10). It reads the numbers twice, the
    // idle ones and the result: that keeps them. 2 puts them back.
    if (in[1] || !in[2])
      matrix_bottom_capture(in[1]);
#endif
    if (in[1] == 1)
      for (uint32_t i = 0; i < SOUL_NOISE_KEYS; i++)
        soul_noise_reset(&soul_noise[i]);
    if (in[1])
      return true;
    const uint32_t n = M_MIN(NOISE_PER_PACKET, NUM_KEYS - in[2]);
    out[1] = (uint8_t)n;
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t k = in[2] + i;
      uint8_t *o = &out[2 + i * 8];
      put16(&o[0], key_matrix[k].adc_rest_value);
      put16(&o[2], key_matrix[k].adc_bottom_out_value);
      const bool measured = SOUL_NOISE_MEASURED(k);
      o[4] = measured ? soul_noise_p2p(&soul_noise[k]) : 0;
      o[5] = measured ? soul_noise_sd10(&soul_noise[k]) : 0;
      o[6] = measured ? soul_noise[k].deep : 0;
      o[7] = 0;
    }
    return true;
  }
  case SOUL_CMD_WAS_TOURNAMENT:
    // Was Tournament mode (removed): older programs still ask, and always
    // hear that it is off (out [1..3] 0). in [1] 0-3 as before.
    return in[1] <= 3;
  case SOUL_CMD_SET_PROFILE: {
    // in [1] profile: switches to it like the profile keys do (everything
    // held is let go first); out [1] the current profile. A profile that does
    // not exist or is not in use is refused.
    // (2.10) While a key is down the switch waits until every key is up (at
    // most 2 s): out [1] is then still the old profile and out [2] = 1. A
    // newer switch replaces a waiting one.
    // (r9) in [2] = 1: quiet, the new profile's number key does not light
    // up (older firmware lights it whatever [2] is)
#if SOUL_PROFILE_WAIT
    if (in[1] >= NUM_PROFILES || in[1] >= eeconfig->active_profiles)
      return false;
    soul_pending_profile = 255;
    if (in[1] != eeconfig->current_profile && soul_any_key_down()) {
      soul_pending_profile =
          (uint8_t)(in[1] | (in[2] == 1 ? SOUL_PENDING_QUIET : 0u));
      soul_pending_since = timer_read();
      out[2] = 1;
    } else if (!soul_select_profile(in[1], in[2] == 1))
      return false;
#else
    if (in[1] >= NUM_PROFILES || !soul_select_profile(in[1], in[2] == 1))
      return false;
#endif
    out[1] = eeconfig->current_profile;
    return true;
  }
  case SOUL_CMD_GET_KEYS: {
    // in: [1] profile [2] offset; out: [1..60] up to 10 keys
    const uint8_t profile = in[1], offset = in[2];
    if (profile >= NUM_PROFILES || offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(KEYS_PER_PACKET, NUM_KEYS - offset);
    memcpy(&out[1], &soul_settings->keys[profile][offset],
           n * sizeof(soul_key_t));
    return true;
  }
  case SOUL_CMD_SET_KEYS: {
    // in: [1] profile [2] offset [3] len [4..63] keys
    const uint8_t profile = in[1], offset = in[2], len = in[3];
    if (profile >= NUM_PROFILES || offset >= NUM_KEYS ||
        len > KEYS_PER_PACKET || len > NUM_KEYS - offset)
      return false;
    soul_key_t keys[KEYS_PER_PACKET];
    memcpy(keys, &in[4], len * sizeof(soul_key_t));
    // Dead zones over 200 together refused; flags, Intent Trigger speed and
    // point brought into range (soul_key_fix)
    for (uint32_t i = 0; i < len; i++)
      if (!soul_key_fix(&keys[i]))
        return false;
    return SOUL_WRITE(keys[profile][offset], keys, len * sizeof(soul_key_t));
  }
  case SOUL_CMD_KEY_PRINT: {
    // in: [1] 0 stop (the numbers stay readable), 1 start a new recording
    if (in[1] == 0)
      kp_stop(&soul_kp);
    else if (in[1] == 1)
      kp_start(&soul_kp, soul_now_us());
    else
      return false;
    out[1] = soul_kp.running;
    return true;
  }
  case SOUL_CMD_KP_STATS: {
    // in: [1] offset; out: [1..60] up to 6 x kp_summary_t
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(STATS_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++)
      kp_summary(&soul_kp, (uint8_t)(offset + i),
                 (kp_summary_t *)&out[1 + i * sizeof(kp_summary_t)]);
    return true;
  }
  case SOUL_CMD_KP_SUGGEST: {
    // in: [1] offset; out: up to 6 x (ok, kp_suggestion_t)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(SUGGEST_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++) {
      uint8_t *p = &out[1 + i * (1 + sizeof(kp_suggestion_t))];
      p[0] = kp_suggest(&soul_kp, (uint8_t)(offset + i),
                        (kp_suggestion_t *)&p[1]);
    }
    return true;
  }
  case SOUL_CMD_KP_APPLY: {
    // in: [1] profile [2..10] bitmap of keys (68 bits) [11] bit 0: also turn
    // Intent Trigger on, bit 1: also the dead zones, bit 2: Ultra Click on
    // where Key Print says it suits the key (and off where it does not);
    // out: [1] keys changed. Writes each picked key's suggested actuation (the
    // firm point), Rapid Trigger and Intent Trigger numbers; keys without
    // enough strokes are left alone.
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES)
      return false;
    uint8_t changed = 0;
    bool ok = true;
    // (The bitmap names keys 0-71: on a board with more keys, in[11] is the
    // flags, not keys 72-79)
    for (uint32_t i = 0; i < M_MIN(NUM_KEYS, 72u); i++) {
      if (!(in[2 + i / 8] & (1u << (i % 8))))
        continue;
      kp_suggestion_t s;
      if (!kp_suggest(&soul_kp, (uint8_t)i, &s))
        continue;
      actuation_t a = eeconfig->profiles[profile].actuation_map[i];
      a.actuation_point = s.actuation;
      a.rt_down = s.rt_down;
      a.rt_up = s.rt_up;
      eeconfig_actuation_fix(&a);
      ok &= EECONFIG_WRITE(profiles[profile].actuation_map[i], &a);
      soul_key_t k = soul_settings->keys[profile][i];
      k.it_speed = s.it_speed;
      k.it_point = s.it_point;
      k.it_lift = s.it_lift;
      if (in[11] & 1)
        k.flags |= SOUL_KEY_INTENT;
      if (in[11] & 2) {
        k.top_dz = s.top_dz;
        k.bottom_dz = s.bottom_dz;
      }
      if (in[11] & 4) {
        if (s.flags & KP_SUGGEST_ULTRA_OK)
          k.flags |= SOUL_KEY_ULTRA;
        else
          k.flags &= (uint8_t)~SOUL_KEY_ULTRA;
      }
      if (!soul_key_fix(&k)) {
        // Dead zones that cover the travel together: left as they were
        k.top_dz = soul_settings->keys[profile][i].top_dz;
        k.bottom_dz = soul_settings->keys[profile][i].bottom_dz;
        soul_key_fix(&k);
      }
      ok &= SOUL_WRITE(keys[profile][i], &k, sizeof(k));
      changed++;
    }
    out[1] = changed;
    return ok;
  }
  case SOUL_CMD_PAIRS: {
    // in: [1] 0 get, 1 set; [2..9] 4 x (a, b) when setting
    // out: 4 x [a, b, changes(2), overlaps(2), avg overlap ms(2), avg gap ms(2),
    //           SOCD advice (KP_SOCD_*)]
    // (counter-strafe practice) [45..52] 4 x the last change of
    // direction in ms (s16: > 0 gap, < 0 both held, 0 = none or same reading)
    // [53..56] 4 x the key it went to (255 = none yet) [57] 1 = these are
    // here [58] 0xC7: older builds leave [45..63] as the last reply had them
    if (in[1] == 1) {
      uint8_t pairs[SOUL_NUM_PAIRS][2];
      memcpy(pairs, &in[2], sizeof(pairs));
      for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++)
        if ((pairs[p][0] >= NUM_KEYS || pairs[p][1] >= NUM_KEYS ||
             pairs[p][0] == pairs[p][1]) &&
            !(pairs[p][0] == 255 && pairs[p][1] == 255))
          return false;
      // Quick Stop follows the pair slots: start over with the new keys
      if (soul_qstop_reset())
        hid_send_reports();
      if (!SOUL_WRITE(pairs, pairs, sizeof(pairs)))
        return false;
      soul_load_pairs();
    } else if (in[1] != 0)
      return false;
    for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
      const kp_pair_t *pr = &soul_kp.pairs[p];
      uint8_t *o = &out[1 + p * 11];
      o[0] = pr->a;
      o[1] = pr->b;
      put16(&o[2], pr->changes);
      put16(&o[4], pr->overlaps);
      put16(&o[6], pr->overlaps ? pr->sum_overlap_ms / pr->overlaps : 0);
      const uint32_t gaps = pr->changes - pr->overlaps;
      put16(&o[8], gaps ? pr->sum_gap_ms / gaps : 0);
      o[10] = kp_pair_socd(pr);
      put16(&out[45 + p * 2], (uint16_t)pr->last_ms);
      out[53 + p] = pr->last_to;
    }
    out[57] = 1;
    out[58] = SOUL_CMD_PAIRS;
    return true;
  }
  case SOUL_CMD_RESET:
    return soul_reset();
  case SOUL_CMD_APPLY_SOCD:
    // in: [1] profile [2] pair slot [3] KP_SOCD_NONE / LAST / DEEPER, or
    // KP_SOCD_UNKNOWN = use Key Print's advice; out: [1] what was written
    return soul_apply_socd(in[1], in[2], in[3], &out[1]);
  case SOUL_CMD_SOCD_STATE: {
    // in: [1] profile; out: per Key Print pair [2 x key, SOCD on the keyboard
    // now: SOCD_OFF..SOCD_OTHER]
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES)
      return false;
    const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
    for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
      const uint8_t a = soul_settings->pairs[p][0];
      const uint8_t b = soul_settings->pairs[p][1];
      uint8_t state = SOCD_OFF;
      for (uint32_t i = 0; a < NUM_KEYS && b < NUM_KEYS && i < NUM_ADVANCED_KEYS; i++)
        if (ak_is_pair(&aks[i], a, b)) {
          state = socd_from_behavior(aks[i].null_bind.behavior);
          // stored the other way round: first / second key swap
          if (aks[i].key == b && (state == SOCD_FIRST || state == SOCD_SECOND))
            state = state == SOCD_FIRST ? SOCD_SECOND : SOCD_FIRST;
          break;
        }
      out[1 + p * 3] = a;
      out[2 + p * 3] = b;
      out[3 + p * 3] = state;
    }
    return true;
  }
  case SOUL_CMD_SOCD_SET:
    // in: [1] profile [2] first key [3] second key [4] SOCD_OFF..SOCD_NEUTRAL
    // [5] 1 = take a or b out of any other SOCD pair
    // out: [1] result [2..3] the clashing pair (or key, 255)
    out[2] = out[3] = 255;
    out[1] = soul_write_socd(in[1], in[2], in[3], in[4], in[5] == 1, &out[2]);
    return true;
  case SOUL_CMD_SOCD_LIST: {
    // in: [1] profile [2] offset; out: [1] pairs in all [2] in this packet,
    // then up to 20 x (first key, second key, SOCD mode), base layer only
    const uint8_t profile = in[1], offset = in[2];
    if (profile >= NUM_PROFILES)
      return false;
    const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
    uint8_t total = 0, n = 0;
    for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++) {
      if (aks[i].type != AK_TYPE_NULL_BIND || aks[i].layer != 0)
        continue;
      if (total >= offset && n < 20) {
        out[3 + n * 3] = aks[i].key;
        out[4 + n * 3] = aks[i].null_bind.secondary_key;
        out[5 + n * 3] = socd_from_behavior(aks[i].null_bind.behavior);
        n++;
      }
      total++;
    }
    out[1] = total;
    out[2] = n;
    return true;
  }
  case SOUL_CMD_LIVE: {
    // in: [1] offset; out: up to 31 x [travel after dead zones, state bits:
    // 0 pressed, 1 fired by Intent Trigger, 2 moving fast, 3 bump guard]
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(LIVE_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t k = offset + i;
      out[1 + i * 2] = key_matrix[k].distance;
      out[2 + i * 2] = (uint8_t)(key_matrix[k].is_pressed |
                                 (intent_state[k].pressed && soul_early_fire(&intent_state[k])) << 1 |
                                 intent_state[k].fast << 2 | soul_bump.active << 3);
    }
    return true;
  }
#if !defined(SOUL_NO_LOWEST)
  case SOUL_CMD_LP_GET: {
    // in: [1] offset; out: [1] Lowest point mode on, bit per profile
    // [2] current profile [3] keys in this packet, then up to 8 x 7 bytes:
    // speed limit, firm point, rest (top dead zone), presses (2), misclicks (2)
    // (presses and misclicks count since power-up)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    uint8_t bits = 0;
    for (uint32_t p = 0; p < NUM_PROFILES; p++)
      if (soul_settings->lowest[p] == 1)
        bits |= (uint8_t)(1u << p);
    out[1] = bits;
    out[2] = eeconfig->current_profile;
    const uint32_t n = M_MIN(LP_PER_PACKET, NUM_KEYS - offset);
    out[3] = (uint8_t)n;
    // [60] bit per key in this packet: confirmation 1 ms or longer (2.08
    // speed ladder) [61] 1.5 ms [62] a reach key (starts stricter)
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t k = offset + i;
      uint8_t *o = &out[4 + i * 7];
      // The speed limit in units/ms, as before 2.08 (the byte kept on the
      // board is now the ladder step)
      o[0] = lp_speed_limit(&soul_lp_learned[k]);
      const uint32_t cfm = lp_confirm_us(&soul_lp_learned[k]);
      if (cfm >= 900)
        out[60] |= (uint8_t)(1u << i);
      if (cfm >= 1400)
        out[61] |= (uint8_t)(1u << i);
      if (soul_lp_keys[k].base > LP_SPEED_DEFAULT)
        out[62] |= (uint8_t)(1u << i);
      o[1] = soul_lp_learned[k].firm;
      o[2] = soul_lp_learned[k].rest;
      put16(&o[3], soul_lp_keys[k].presses);
      put16(&o[5], soul_lp_keys[k].misclicks);
    }
    return true;
  }
  case SOUL_CMD_LP_SET: {
    // in: [1] profile [2] 0 off, 1 on; out: [1] bit per profile
    const uint8_t profile = in[1], on = in[2];
    if (profile >= NUM_PROFILES || on > 1)
      return false;
    if (!SOUL_WRITE(lowest[profile], &on, 1))
      return false;
    uint8_t bits = 0;
    for (uint32_t p = 0; p < NUM_PROFILES; p++)
      if (soul_settings->lowest[p] == 1)
        bits |= (uint8_t)(1u << p);
    out[1] = bits;
    return true;
  }
  case SOUL_CMD_LP_MORE: {
    // 4.0, what else the keys learned and what they play with now.
    // in: [1] offset; out: [1] 1 (this layout) [2] bit per profile: every
    // setting adjusts itself [3] keys in this packet, then up to 6 x 9 bytes:
    // [0] the let-go distance learned (signed: travel units added to the
    //     key's own Rapid Trigger distances, or to its Intent lift)
    // [1] the let-go distance it plays with in the current profile (Rapid
    //     Trigger's, or the lift; 0 = it has none)
    // [2] the point a slow press fires at in the current profile (the firm
    //     point, or a plain key's actuation point; 0 = the key does not
    //     learn in this profile)
    // [3] how deep a clean press usually goes (0 = not known yet)
    // [4] how careful: two bits each for the speed step, the firm point and
    //     the let-go distance (0-3: a step lower after 32, 128, 512, 2048
    //     clean presses)
    // [5] the fastest movement that did not fire (units/ms), [6] the deepest
    //     (travel), [7] the most a pressed key rose and came back (travel):
    //     no value goes lower than these allow
    // [8] bit 0-2: that kind is on trial after a step lower; bit 3: the key
    //     learns as a plain key (no early press) in the current profile;
    //     bit 4: the let-go distance in [1] is the lift (no Rapid Trigger);
    //     bit 5: the speed step is over where the key starts, bit 6: the
    //     firm point is (they come back a step every 256 clean presses)
    // [58] the current profile ([1], [2] and bits 3-4 are for it)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    out[1] = 1;
    for (uint32_t p = 0; p < NUM_PROFILES; p++)
      if (soul_learn_all((uint8_t)p))
        out[2] |= (uint8_t)(1u << p);
    const uint32_t n = M_MIN(6, NUM_KEYS - offset);
    out[3] = (uint8_t)n;
    out[58] = eeconfig->current_profile;
    out[59] = SOUL_MORE_KEPT; // (0: this keyboard learns it again after power-up)
    const bool all = soul_learn_all(eeconfig->current_profile);
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t key = offset + i;
      const lp_key_t *k = &soul_lp_keys[key];
      uint8_t *o = &out[4 + i * 9];
      o[0] = (uint8_t)k->more.rt;
      const soul_key_t *u = SOUL_KEY(key);
      const actuation_t *a = &CURRENT_PROFILE.actuation_map[key];
      const bool plain = soul_plain_key(key);
      const bool lp = !plain && (soul_lowest_on() || (all && soul_intent_on(u)));
      if (lp || (all && !plain)) {
        soul_key_t e;
        if (lp)
          lp_effective_key(u, &soul_lp_learned[key], k, &e, &o[2]);
        else
          o[2] = lp_plain(u, &soul_lp_learned[key], k, a->actuation_point, &e);
        o[1] = a->rt_down ? lp_rt(k, a->rt_up ? a->rt_up : a->rt_down)
               : lp       ? e.it_lift
                          : 0;
        if (lp && !a->rt_down)
          o[8] |= 16;
      }
      if (soul_lp_learned[key].speed > k->base)
        o[8] |= 32;
      if (soul_lp_learned[key].firm >= LP_FIRM_DEFAULT + LP_FIRM_STEP)
        o[8] |= 64;
      o[3] = k->more.depth;
      o[4] = k->more.back & 0x3F;
      memcpy(&o[5], k->more.ev, 3);
      for (uint32_t j = 0; j < LP_KINDS; j++)
        if (k->probe[j])
          o[8] |= (uint8_t)(1u << j);
      if (!lp && all && !plain)
        o[8] |= 8;
    }
    return true;
  }
  case SOUL_CMD_LP_RESET: {
    // in: [1] key, or 255 = every key. Forgets what was learned (and saves)
    const uint8_t key = in[1];
    if (key != 255 && key >= NUM_KEYS)
      return false;
    soul_lp_reset(key);
    soul_lp_dirty = false;
    return soul_lp_save();
  }
#endif
#if !defined(SOUL_NO_EXTRAS)
  case SOUL_CMD_QSTOP: {
    // in: [1] profile [2] 0 get, 1 set [3] bit per Key Print pair slot
    // [4] tap length ms (1-150); out: [1] bits [2] ms [3..4] stops done
    // since power-up
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES || in[2] > 1)
      return false;
    if (in[2] == 1) {
      if (in[3] >> SOUL_NUM_PAIRS || !in[4] || in[4] > SOUL_QSTOP_MAX_MS)
        return false;
      if (!SOUL_WRITE(qstop[profile], &in[3], 1) ||
          !SOUL_WRITE(qstop_ms[profile], &in[4], 1))
        return false;
    }
    out[1] = soul_settings->qstop[profile];
    out[2] = soul_settings->qstop_ms[profile];
    put16(&out[3], soul_qstop_count);
    return true;
  }
  case SOUL_CMD_MULTI: {
    // in: [1] profile [2] 0 get, 1 set [3..14] 4 x (key, count, gap ms),
    // key 255 = unused; out: [1..12] the same
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES || in[2] > 1)
      return false;
    if (in[2] == 1) {
      soul_multi_t m[SOUL_NUM_MULTI];
      memcpy(m, &in[3], sizeof(m));
      for (uint32_t i = 0; i < SOUL_NUM_MULTI; i++) {
        if (m[i].key == 255)
          continue;
        if (m[i].key >= NUM_KEYS || m[i].count < 2 || m[i].count > 8 ||
            m[i].gap_ms < 5 || m[i].gap_ms > 50)
          return false;
        for (uint32_t j = 0; j < i; j++)
          if (m[j].key == m[i].key)
            return false;
      }
      if (profile == eeconfig->current_profile && soul_multi_reset())
        hid_send_reports();
      if (!SOUL_WRITE(multi[profile], m, sizeof(m)))
        return false;
    }
    memcpy(&out[1], soul_settings->multi[profile], sizeof(soul_multi_t) * SOUL_NUM_MULTI);
    return true;
  }
  case SOUL_CMD_UNFIRED: {
    // in: [1] offset; out: up to 15 x kp_unfired_t (Key Print strokes that
    // never fired: count, deepest, average depth)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(UNFIRED_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++)
      kp_unfired(&soul_kp, (uint8_t)(offset + i),
                 (kp_unfired_t *)&out[1 + i * sizeof(kp_unfired_t)]);
    return true;
  }
#endif
  case SOUL_CMD_BOARD: {
    // in[1..2] offset -> [1..2] block size, [3] bytes sent, [4..] the bytes
    // of the board block (include/soul_board.h). Size 0 = no block.
#if defined(SOUL_BOARD_BLOCK)
    const uint32_t size = sizeof(soul_board_t);
    const uint32_t offset = in[1] | (uint32_t)in[2] << 8;
    const uint32_t n = offset >= size ? 0 : M_MIN(size - offset, BOARD_PER_PACKET);
    put16(&out[1], size);
    out[3] = (uint8_t)n;
    memcpy(&out[4], (const uint8_t *)&soul_board + offset, n);
#else
    put16(&out[1], 0);
    out[3] = 0;
#endif
    return true;
  }
#if defined(BOARD_USB_HS_OPT)
  case SOUL_CMD_USB_SPEED:
    return board_usb_speed_command(in, out);
#endif
  case SOUL_CMD_KEYS:
    out[1] = 1;
    return true;
  case SOUL_CMD_RTP:
    return soul_rtp_command(in, out);
#if SOUL_TWO_LANES
  case SOUL_CMD_LANES:
    return soul_lanes_command(in, out);
#endif
#if defined(MATRIX_LIVE_SWITCH)
  case 0xDE: {
    // SCAN op 22, "Always reading" (docs/PROTOCOL.md), as on the Soul AT32
    // builds: [2] 1 = set it, [3] on; out [1] 4 = not saved [2] on now
    // [3] 1 = the scan that can is running
    if (in[1] != 22 || in[2] > 1 || in[3] > 1)
      return false;
    const uint8_t off = !in[3];
    out[1] = 0;
    if (in[2] && off != soul_settings->live_off &&
        !wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                 offsetof(soul_settings_t, live_off),
                             &off, 1))
      out[1] = 4;
    uint8_t scan[8];
    analog_scan_state(scan);
    out[2] = !soul_settings->live_off;
    out[3] = scan[0] == scan[1] && !scan[7];
    return true;
  }
#endif
  default:
#if defined(SOUL_AT32_UNIVERSAL)
    return sa_command(in, out, handled);
#elif defined(SOUL_AT32_VENDOR)
    // A fixed board behind a maker's updater (NuPhy): LEAVE 0xD7
    return soul_vendor_command(in, out, handled);
#else
    *handled = false;
    return false;
#endif
  }
}

#endif
