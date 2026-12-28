/*
 * Key scan for boards whose Hall sensors sit behind two external SPI ADCs
 * (12-bit, 16 channels, TI ADS795x type, "manual mode") and 8:1 analog
 * multiplexers: the NuPhy Air75 HE (keyboards/soul-at32-nuphy).
 *
 *  - ADC 0 on SPI1 (PA5 SCK, PA6 MISO, PA7 MOSI), ADC 1 on SPI3 (PB3 SCK,
 *    PB4 MISO, PB5 MOSI), one chip-select for both (PC4, active low).
 *  - Multiplexer select bits 0, 1, 2 on PA0, PA1, PA3. PA2 is held low and
 *    PA11 / PA12 high the whole time.
 *  - Command word 0x1800 | channel << 7: manual mode, program the channel,
 *    2.5 V range, normal power, the channel number in reply bits 15..12. A
 *    reply carries the conversion asked for two frames earlier.
 *  - SPI: master, 16-bit frames, mode 0, 13.5 MHz (SPI1 = APB2 216 MHz / 16,
 *    SPI3 = APB1 108 MHz / 8; the ADC allows 20 MHz).
 *
 * These facts, the pin set-up and the wiring table (keyboard folder,
 * SPI_ADC_KEYS) come from androettop/open-air75he (GPL-3.0-or-later),
 * firmware/src/sensors.rs and firmware/keymap.json. This file is Soul's own
 * C version of that scan.
 *
 * One frame = every multiplexer position with a key: switch the multiplexers,
 * wait SPI_ADC_SETTLE_US, then clock both ADCs together through the channels
 * that have a key at that position (plus 2 frames for the latency). The scan
 * is blocking and runs in analog_task (about 0.1 ms a frame); every call
 * finishes one frame, counted for the matrix (ANALOG_HAS_FRAME_COUNT).
 *
 * With SPI_ADC_COLUMNS (round 9) the matrix works on a position's keys while
 * the next one settles, and a key that moves or is held is read again between
 * two positions ("always reading", analog_live_set).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#if defined(SOUL_SPI_ADC_SCAN)

#include "at32f402_405.h"

#define SPI_ADC_NUM_ADCS 2
#define SPI_ADC_NUM_CHANNELS 16
#define SPI_ADC_MAX_POSITIONS 8
#define SPI_ADC_LATENCY 2
#define SPI_ADC_NONE 0xFF

#if !defined(SPI_ADC_SETTLE_US)
#define SPI_ADC_SETTLE_US 3
#endif
#if !defined(SPI_ADC_NUM_POSITIONS)
#define SPI_ADC_NUM_POSITIONS SPI_ADC_MAX_POSITIONS
#endif
// Polls of the SPI status before a frame is given up (a frame takes ~1.2 us)
#define SPI_ADC_WAIT_TRIES 10000u

_Static_assert(SPI_ADC_NUM_POSITIONS <= SPI_ADC_MAX_POSITIONS,
               "8:1 multiplexers");

typedef struct {
  uint8_t adc, pos, ch;
} spi_adc_site_t;

static const spi_adc_site_t spi_adc_keys[] = SPI_ADC_KEYS;
_Static_assert(sizeof(spi_adc_keys) / sizeof(spi_adc_keys[0]) == NUM_KEYS,
               "SPI_ADC_KEYS needs one entry per key");

// Channels with a key, per ADC and position, in channel order. A position
// where one ADC has fewer channels repeats its last one.
static uint8_t spi_adc_list[SPI_ADC_NUM_ADCS][SPI_ADC_MAX_POSITIONS]
                           [SPI_ADC_NUM_CHANNELS];
static uint8_t spi_adc_len[SPI_ADC_NUM_ADCS][SPI_ADC_MAX_POSITIONS];
// Key at each site (SPI_ADC_NONE = none)
static uint8_t spi_adc_key_at[SPI_ADC_NUM_ADCS][SPI_ADC_MAX_POSITIONS]
                             [SPI_ADC_NUM_CHANNELS];

static uint16_t spi_adc_values[NUM_KEYS];
static uint32_t spi_adc_frames;
static uint32_t spi_adc_frame_cycles;
// Replies whose channel bits named no key of the position (wiring or SPI
// trouble), and frames the SPI never finished
uint32_t spi_adc_bad_replies;
uint32_t spi_adc_timeouts;

//--------------------------------------------------------------------+
// Pins and SPI
//--------------------------------------------------------------------+

static void spi_adc_pin(gpio_type *port, uint16_t pins, gpio_mode_type mode,
                        gpio_pull_type pull) {
  gpio_init_type g;
  gpio_default_para_init(&g);
  g.gpio_pins = pins;
  g.gpio_mode = mode;
  g.gpio_out_type = GPIO_OUTPUT_PUSH_PULL;
  g.gpio_pull = pull;
  g.gpio_drive_strength = GPIO_DRIVE_STRENGTH_STRONGER;
  gpio_init(port, &g);
}

static void spi_adc_pins_init(void) {
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOC_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI1_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI3_PERIPH_CLOCK, TRUE);

  // Levels first, so the outputs come up at them: PA0..PA3 low (select 0,
  // PA2 held low), PA11 / PA12 high, chip-select high (idle)
  GPIOA->clr = GPIO_PINS_0 | GPIO_PINS_1 | GPIO_PINS_2 | GPIO_PINS_3;
  GPIOA->scr = GPIO_PINS_11 | GPIO_PINS_12;
  GPIOC->scr = GPIO_PINS_4;
  spi_adc_pin(GPIOA,
              GPIO_PINS_0 | GPIO_PINS_1 | GPIO_PINS_2 | GPIO_PINS_3 |
                  GPIO_PINS_11 | GPIO_PINS_12,
              GPIO_MODE_OUTPUT, GPIO_PULL_NONE);
  spi_adc_pin(GPIOC, GPIO_PINS_4, GPIO_MODE_OUTPUT, GPIO_PULL_NONE);

  // SPI1 on PA5..PA7 (mux 5), SPI3 on PB3..PB5 (mux 6), with pull-ups
  spi_adc_pin(GPIOA, GPIO_PINS_5 | GPIO_PINS_6 | GPIO_PINS_7, GPIO_MODE_MUX,
              GPIO_PULL_UP);
  gpio_pin_mux_config(GPIOA, GPIO_PINS_SOURCE5, GPIO_MUX_5);
  gpio_pin_mux_config(GPIOA, GPIO_PINS_SOURCE6, GPIO_MUX_5);
  gpio_pin_mux_config(GPIOA, GPIO_PINS_SOURCE7, GPIO_MUX_5);
  spi_adc_pin(GPIOB, GPIO_PINS_3 | GPIO_PINS_4 | GPIO_PINS_5, GPIO_MODE_MUX,
              GPIO_PULL_UP);
  gpio_pin_mux_config(GPIOB, GPIO_PINS_SOURCE3, GPIO_MUX_6);
  gpio_pin_mux_config(GPIOB, GPIO_PINS_SOURCE4, GPIO_MUX_6);
  gpio_pin_mux_config(GPIOB, GPIO_PINS_SOURCE5, GPIO_MUX_6);

  // Master, mode 0, MSB first, software chip-select (held high inside),
  // 16-bit frames; divider /16 on SPI1 (APB2) and /8 on SPI3 (APB1)
  const uint32_t ctrl1 = (1u << 2) | (1u << 8) | (1u << 9) | (1u << 11);
  SPI1->ctrl1 = ctrl1 | (3u << 3);
  SPI1->ctrl2 = 0;
  SPI1->ctrl1 = ctrl1 | (3u << 3) | (1u << 6);
  SPI3->ctrl1 = ctrl1 | (2u << 3);
  SPI3->ctrl2 = 0;
  SPI3->ctrl1 = ctrl1 | (2u << 3) | (1u << 6);
  // Drop anything left in the receive buffers
  (void)SPI1->dt;
  (void)SPI3->dt;
}

#if !defined(SPI_ADC_COLUMNS)
static void spi_adc_delay_us(uint32_t us) {
  const uint32_t start = board_cycle_count();
  const uint32_t cycles = (F_CPU / 1000000u) * us;
  while (board_cycle_count() - start < cycles)
    ;
}
#endif

static inline void spi_adc_select(uint32_t pos) {
  // PA0 = bit 0, PA1 = bit 1, PA3 = bit 2; set and clear in one write
  const uint32_t set = (pos & 1u) | (pos & 2u) | ((pos & 4u) << 1);
  const uint32_t clear = ~set & 0x0Bu;
  GPIOA->scr = set | (clear << 16);
}

static inline uint16_t spi_adc_command(uint8_t ch) {
  return (uint16_t)(0x1800u | ((uint32_t)(ch & 0x0Fu) << 7));
}

// One 16-bit frame to both ADCs at once
static inline void spi_adc_frame(uint16_t cmd0, uint16_t cmd1, uint16_t *rx0,
                                 uint16_t *rx1) {
  GPIOC->clr = GPIO_PINS_4;
  SPI1->dt = cmd0;
  SPI3->dt = cmd1;
  uint32_t n = 0;
  while (!(SPI1->sts & SPI_I2S_RDBF_FLAG && SPI3->sts & SPI_I2S_RDBF_FLAG) &&
         ++n < SPI_ADC_WAIT_TRIES)
    ;
  if (n >= SPI_ADC_WAIT_TRIES)
    spi_adc_timeouts++;
  *rx0 = (uint16_t)SPI1->dt;
  *rx1 = (uint16_t)SPI3->dt;
  GPIOC->scr = GPIO_PINS_4;
}

static inline void spi_adc_take(uint32_t adc, uint32_t pos, uint16_t reply) {
  const uint8_t key = spi_adc_key_at[adc][pos][reply >> 12];
  if (key == SPI_ADC_NONE) {
    spi_adc_bad_replies++;
    return;
  }
  spi_adc_values[key] = reply & 0x0FFFu;
}

#if defined(SPI_ADC_COLUMNS)
//--------------------------------------------------------------------+
// Columns and live readings
//--------------------------------------------------------------------+

// Readings of a live visit that are averaged, as on the other Soul builds
#define SPI_ADC_LIVE_READS 4u
#define SPI_ADC_LIVE_RING 4u
// The check of the live readings: the scan's own reading lies between the live
// ones before and after it, or this many counts outside. A quarter of the
// looks wrong, or as many visits in a row without a good reply, and the keys
// are read by the scan alone until the next power-up
#define SPI_ADC_LIVE_NEAR 24u
#define SPI_ADC_LIVE_LOOKS 64u
#define SPI_ADC_LIVE_WRONG 16u

static uint32_t col_seq[SPI_ADC_NUM_POSITIONS];
static uint32_t col_cycles[SPI_ADC_NUM_POSITIONS];
// The last whole scan, start to start
static uint32_t scan_cycles, scan_began;

// A visit: the live keys of one position, at most one on each ADC
typedef struct {
  uint8_t pos;
  uint8_t key[SPI_ADC_NUM_ADCS]; // SPI_ADC_NONE = none
  uint32_t at;                   // when it was last read, live or not
} spi_adc_visit_t;
static spi_adc_visit_t visit[ANALOG_LIVE_KEYS];
static uint8_t visits, visit_every, visit_since;
static uint8_t live_was[ANALOG_LIVE_KEYS], live_was_n;

static analog_live_t live_ring[SPI_ADC_LIVE_RING];
static uint32_t live_head, live_tail;
uint32_t spi_adc_live_reads; // (visits, for the tests)

static struct {
  uint8_t key, looks, wrong, silent;
  bool got, seen;
  uint16_t live, own;
} live_check = {.key = SPI_ADC_NONE};
static uint8_t live_bad; // ANALOG_SCAN_DIFFERS: no more of them

static void spi_adc_live_stop(void) {
  live_bad = ANALOG_SCAN_DIFFERS;
  visits = 0;
}

// The key that is checked was read live: is what the scan read in between?
static void spi_adc_live_look(uint32_t key, uint32_t now) {
  if (live_check.key != key) {
    // (Another key: from its next reading on)
    live_check.key = (uint8_t)key;
    live_check.got = false;
  } else if (live_check.got && live_check.seen) {
    const uint32_t lo = M_MIN(live_check.live, now);
    const uint32_t hi = M_MAX(live_check.live, now);
    if (live_check.own + SPI_ADC_LIVE_NEAR < lo ||
        live_check.own > hi + SPI_ADC_LIVE_NEAR)
      live_check.wrong++;
    if (++live_check.looks == SPI_ADC_LIVE_LOOKS) {
      if (live_check.wrong >= SPI_ADC_LIVE_WRONG)
        spi_adc_live_stop();
      live_check.looks = live_check.wrong = 0;
    }
  }
  live_check.live = (uint16_t)now;
  live_check.got = true;
  live_check.seen = false;
}

// Read one visit's keys. (Its position has settled)
static void spi_adc_live_read(spi_adc_visit_t *v) {
  uint32_t sum[SPI_ADC_NUM_ADCS] = {0}, good[SPI_ADC_NUM_ADCS] = {0};
  uint32_t ch[SPI_ADC_NUM_ADCS];
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
    ch[a] = v->key[a] == SPI_ADC_NONE ? 0 : spi_adc_keys[v->key[a]].ch;
  const uint16_t c0 = spi_adc_command((uint8_t)ch[0]);
  const uint16_t c1 = spi_adc_command((uint8_t)ch[1]);
  for (uint32_t i = 0; i < SPI_ADC_LIVE_READS + SPI_ADC_LATENCY; i++) {
    uint16_t r[SPI_ADC_NUM_ADCS];
    spi_adc_frame(c0, c1, &r[0], &r[1]);
    if (i < SPI_ADC_LATENCY)
      continue;
    for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
      if ((uint32_t)(r[a] >> 12) == ch[a]) {
        sum[a] += r[a] & 0x0FFFu;
        good[a]++;
      }
  }
  const uint32_t now = board_cycle_count();
  v->at = now;
  spi_adc_live_reads++;
  analog_live_t *const out = &live_ring[live_head % SPI_ADC_LIVE_RING];
  uint32_t n = 0;
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++) {
    const uint32_t k = v->key[a];
    if (k == SPI_ADC_NONE)
      continue;
    if (good[a] != SPI_ADC_LIVE_READS) {
      // (Not one of them is used: the key waits for its own turn)
      spi_adc_bad_replies++;
      if (++live_check.silent == SPI_ADC_LIVE_WRONG)
        spi_adc_live_stop();
      continue;
    }
    live_check.silent = 0;
    out->key[n] = (uint8_t)k;
    const uint32_t v16 = sum[a] * (16u / SPI_ADC_LIVE_READS);
#if defined(MATRIX_INVERT_ADC_VALUES)
    out->raw16[n++] = (uint16_t)(ADC_MAX_VALUE * 16u - v16);
#else
    out->raw16[n++] = (uint16_t)v16;
#endif
    if (live_check.key == k || !live_check.got)
      spi_adc_live_look(k, sum[a] / SPI_ADC_LIVE_READS);
  }
  if (!n)
    return;
  out->n = (uint8_t)n;
  out->cycles = now;
  live_head++;
}

// Whether a live visit goes in now, before position `next`: the one whose last
// reading is the oldest, unless its own position comes next
static spi_adc_visit_t *spi_adc_live_due(uint32_t next) {
  if (!visits || ++visit_since < visit_every)
    return NULL;
  const uint32_t now = board_cycle_count();
  spi_adc_visit_t *best = NULL;
  uint32_t oldest = 0;
  for (uint32_t i = 0; i < visits; i++) {
    const uint32_t age = now - visit[i].at;
    if (visit[i].pos != next && age >= oldest) {
      oldest = age;
      best = &visit[i];
    }
  }
  // (Read a moment ago: next time, half way to its next turn. Every one of
  // them has to wait then)
  if (!best || oldest * SPI_ADC_NUM_POSITIONS < scan_cycles)
    return NULL;
  visit_since = 0;
  return best;
}

void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  if (live_bad)
    return;
  n = M_MIN(n, (uint32_t)ANALOG_LIVE_KEYS);
  visit_every = (uint8_t)M_MAX(every, 1u);
  if (n == live_was_n && !memcmp(keys, live_was, n))
    return;
  memcpy(live_was, keys, n);
  live_was_n = (uint8_t)n;
  const uint32_t now = board_cycle_count();
  uint32_t m = 0;
  bool checked = false;
  for (uint32_t i = 0; i < n; i++) {
    const uint32_t k = keys[i];
    if (k >= NUM_KEYS)
      continue;
    checked |= k == live_check.key;
    const spi_adc_site_t *const s = &spi_adc_keys[k];
    uint32_t j = 0;
    while (j < m &&
           (visit[j].pos != s->pos || visit[j].key[s->adc] != SPI_ADC_NONE))
      j++;
    if (j == m) {
      visit[m++] = (spi_adc_visit_t){s->pos, {SPI_ADC_NONE, SPI_ADC_NONE}, now};
    }
    visit[j].key[s->adc] = (uint8_t)k;
  }
  visits = (uint8_t)m;
  if (!checked)
    live_check.got = false;
}

// (The one read longest ago is always next, moving or held)
void analog_live_fast(uint32_t n) { (void)n; }

uint32_t analog_live_columns(void) {
  uint32_t c = 0;
  for (uint32_t i = 0; i < visits; i++)
    c |= 1u << visit[i].pos;
  return c;
}

bool analog_live_take(analog_live_t *out) {
  if (live_head == live_tail)
    return false;
  if (live_head - live_tail > SPI_ADC_LIVE_RING)
    live_tail = live_head - 1u;
  *out = live_ring[live_tail++ % SPI_ADC_LIVE_RING];
  return true;
}

// The select lines move, and the CPU works on what is in until they have
// settled
static void spi_adc_settle(uint32_t pos) {
  spi_adc_select(pos);
  const uint32_t start = board_cycle_count();
  matrix_column_hook();
  while (board_cycle_count() - start < F_CPU / 1000000u * SPI_ADC_SETTLE_US)
    ;
}

static inline void spi_adc_column_begin(uint32_t pos) {
  spi_adc_visit_t *const v = spi_adc_live_due(pos);
  if (v) {
    const uint32_t at = v->pos;
    spi_adc_settle(at);
    // (The matrix may have made another list meanwhile)
    if (v < &visit[visits] && v->pos == at)
      spi_adc_live_read(v);
  }
  spi_adc_settle(pos);
}

static inline void spi_adc_column_end(uint32_t pos) {
  const uint32_t now = board_cycle_count();
  col_cycles[pos] = now;
  col_seq[pos]++;
  for (uint32_t i = 0; i < visits; i++)
    if (visit[i].pos == pos)
      visit[i].at = now;
  if (live_check.got && spi_adc_keys[live_check.key].pos == pos) {
    live_check.own = spi_adc_values[live_check.key];
    live_check.seen = true;
  }
}
#else
static inline void spi_adc_column_begin(uint32_t pos) {
  spi_adc_select(pos);
  spi_adc_delay_us(SPI_ADC_SETTLE_US);
}
static inline void spi_adc_column_end(uint32_t pos) { (void)pos; }
#endif

static void spi_adc_scan(void) {
  for (uint32_t pos = 0; pos < SPI_ADC_NUM_POSITIONS; pos++) {
    const uint32_t n0 = spi_adc_len[0][pos], n1 = spi_adc_len[1][pos];
    if (n0 == 0 && n1 == 0)
      continue;
    spi_adc_column_begin(pos);
    const uint32_t n = (n0 > n1 ? n0 : n1) + SPI_ADC_LATENCY;
    for (uint32_t i = 0; i < n; i++) {
      // Past the end of a list: repeat its last channel (or channel 0 for an
      // ADC with nothing here, whose replies are thrown away)
      const uint8_t c0 = n0 ? spi_adc_list[0][pos][i < n0 ? i : n0 - 1] : 0;
      const uint8_t c1 = n1 ? spi_adc_list[1][pos][i < n1 ? i : n1 - 1] : 0;
      uint16_t r0, r1;
      spi_adc_frame(spi_adc_command(c0), spi_adc_command(c1), &r0, &r1);
      // The first two replies are the last position's padding
      if (i < SPI_ADC_LATENCY)
        continue;
      if (i - SPI_ADC_LATENCY < n0)
        spi_adc_take(0, pos, r0);
      if (i - SPI_ADC_LATENCY < n1)
        spi_adc_take(1, pos, r1);
    }
    spi_adc_column_end(pos);
  }
  spi_adc_select(0);
  spi_adc_frame_cycles = board_cycle_count();
#if defined(SPI_ADC_COLUMNS)
  scan_cycles = spi_adc_frame_cycles - scan_began;
  scan_began = spi_adc_frame_cycles;
#endif
  spi_adc_frames++;
}

//--------------------------------------------------------------------+
// Analog API
//--------------------------------------------------------------------+

void analog_init(void) {
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
    for (uint32_t p = 0; p < SPI_ADC_MAX_POSITIONS; p++) {
      spi_adc_len[a][p] = 0;
      for (uint32_t c = 0; c < SPI_ADC_NUM_CHANNELS; c++)
        spi_adc_key_at[a][p][c] = SPI_ADC_NONE;
    }
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    const spi_adc_site_t *s = &spi_adc_keys[k];
    if (s->adc < SPI_ADC_NUM_ADCS && s->pos < SPI_ADC_NUM_POSITIONS &&
        s->ch < SPI_ADC_NUM_CHANNELS &&
        spi_adc_key_at[s->adc][s->pos][s->ch] == SPI_ADC_NONE)
      spi_adc_key_at[s->adc][s->pos][s->ch] = (uint8_t)k;
  }
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
    for (uint32_t p = 0; p < SPI_ADC_NUM_POSITIONS; p++)
      for (uint32_t c = 0; c < SPI_ADC_NUM_CHANNELS; c++)
        if (spi_adc_key_at[a][p][c] != SPI_ADC_NONE)
          spi_adc_list[a][p][spi_adc_len[a][p]++] = (uint8_t)c;

  spi_adc_pins_init();
  // Two frames, so every value is a real reading before the matrix starts
  spi_adc_scan();
  spi_adc_scan();
}

void analog_task(void) { spi_adc_scan(); }

uint16_t analog_read(uint8_t key) { return spi_adc_values[key]; }

uint32_t analog_frame_count(void) { return spi_adc_frames; }

uint32_t analog_frame_cycles(void) { return spi_adc_frame_cycles; }

#if defined(SPI_ADC_COLUMNS)
uint32_t analog_num_keys(void) { return NUM_KEYS; }

uint32_t analog_num_columns(void) { return SPI_ADC_NUM_POSITIONS; }

uint32_t analog_column_keys(uint32_t column, uint8_t *keys) {
  uint32_t n = 0;
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
    for (uint32_t i = 0; i < spi_adc_len[a][column]; i++)
      keys[n++] = spi_adc_key_at[a][column][spi_adc_list[a][column][i]];
  return n;
}

uint32_t analog_column_seq(uint32_t column) { return col_seq[column]; }

uint32_t analog_column_cycles(uint32_t column) { return col_cycles[column]; }

// (Under 1 ms: what holds the main loop up is not the scan)
uint32_t analog_scan_us(void) {
  const uint32_t us = scan_cycles / (F_CPU / 1000000u);
  return us < 1000u ? us : 0;
}

void analog_scan_state(uint8_t *out) {
  out[0] = out[1] = ANALOG_SCAN_ONE;
  out[2] = out[3] = out[4] = 0;
  out[5] = SPI_ADC_SETTLE_US;
  out[6] = SPI_ADC_NUM_ADCS;
  out[7] = live_bad;
}
#endif

#endif
