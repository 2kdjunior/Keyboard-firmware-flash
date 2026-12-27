/*
 * Soul Instant 68: the three readers' streams (instant/common/instant_frame.h)
 * as the keyboard's analog driver.
 *
 *   reader 1  SPI1: CS PA4 (leg 20), SCK PA5 (21), MOSI PA7 (23)
 *   reader 2  SPI2: CS PB12 (30), SCK PB13 (32), MOSI PC3 (11)
 *   reader 3  SPI3: CS PA15 (50), SCK PC10 (51), MOSI PC12 (53)
 *
 * Each SPI is a slave that only receives; DMA puts the bytes into a ring of
 * 32 frames, round and round, so receiving costs the CPU nothing. The select
 * lines are not given to the SPIs: a slave of this kind does not start
 * counting its bits afresh when its select goes up, so one bent clock edge
 * would shift everything after it for good. Instead they are plain inputs.
 * To line a stream up (at the start, and after IC_BAD_LIMIT bad frames in a
 * row) an interrupt waits for the select's rising edge and starts the SPI
 * and the DMA from nothing in the pause between two frames (about 1 us).
 * While everything is well no interrupt runs at all.
 *
 * Readings go to the matrix two ways: a key that moves as soon as its frame
 * is in (analog_live_take; the readers say in each frame whether anything
 * moved, so the others cost next to nothing), and every key in turn on one of
 * twelve columns (three readers, four parts each), every INSTANT_SCAN_US by the
 * clock, with the average of its last readings, taken out of the ring then.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#if defined(SOUL_INSTANT)

#include "at32f402_405.h"
#include "matrix.h"

// The frames' CRC in the chip's unit: it takes a word as fast as it is
// written. link_crc_check has seen that it gives the right answer
#define CRC_RST_16B ((1u << 0) | (CRC_POLY_SIZE_16B << 3))
#define IC_FRAME_CRC(a, b, c, d)                                               \
  (link_crc_unit ? link_crc(a, b, c, d) : ic_frame_crc(a, b, c, d))
static bool link_crc_unit;
// (In between the unit is the settings' again: crc32_compute)
__attribute__((always_inline)) static inline void link_crc_mine(void) {
  CRC->poly = 0x1021u;
  CRC->idt = 0xFFFFu;
}
__attribute__((always_inline)) static inline void link_crc_back(void) {
  CRC->poly = 0x04C11DB7u;
  CRC->idt = 0xFFFFFFFFu;
  CRC->ctrl = 1u;
}
#define IC_CRC_BEGIN link_crc_mine
#define IC_CRC_END link_crc_back
__attribute__((always_inline)) static inline uint32_t
link_crc(uint32_t w0, uint32_t w1, uint32_t w2, uint32_t w3) {
  CRC->ctrl = CRC_RST_16B;
  CRC->dt = w0;
  CRC->dt = w1;
  CRC->dt = w2;
  CRC->dt = w3;
  return CRC->dt & 0xFFFFu;
}
#include "soul_instant.h"

static void link_crc_check(void) {
  crm_periph_clock_enable(CRM_CRC_PERIPH_CLOCK, TRUE);
  link_crc_mine();
  uint32_t w[4] = {0xA1234567u, 0x89ABCDEFu, 0x02468ACEu, 0x13579BDFu};
  bool same = true;
  for (uint32_t i = 0; i < 64; i++) {
    same = same && link_crc(w[0], w[1], w[2], w[3]) ==
                       ic_frame_crc(w[0], w[1], w[2], w[3]);
    w[i % 4u] = w[i % 4u] * 0x41C64E6Du + 12345u;
  }
  link_crc_back();
  link_crc_unit = same;
}

#define US (F_CPU / 1000000u)
#define RING_FRAMES 32u
#define RING_BYTES (RING_FRAMES * 16u)
// A frame comes every 7.06 us
#define LAP_CYCLES (706u * US / 100u)
// Longer than this since the last look: the ring may have gone round
#define RING_SAFE_CYCLES ((RING_FRAMES - 2u) * LAP_CYCLES)
// No good frame for this long: the reader is silent, its keys let go
#define SILENT_CYCLES (1000u * US)
#define COLUMNS 12u
#define PARTS (COLUMNS / IC_READERS) // of a reader's inputs
#define PART_INPUTS (24u / PARTS)
#define COLUMN_CYCLES (INSTANT_SCAN_US * US / COLUMNS)
// How far back the slots are read: two of each input. The rest of the ring is
// what may come in while that is done
#define RING_LOOK 24u
// A key that moved and that nothing new is said of still is where it was, but
// the matrix' filter goes only a part of the way with each reading: it is
// worked on again with the same one, a lap apart, until it is there
#define SETTLE_CYCLES LAP_CYCLES
#define SETTLE_COUNTS 6u
#define SETTLE_MOST 12u
// ... but further off than this only once its slot has said the same: one
// frame in 65,536 damaged ones has the right CRC, and the matrix lets a
// reading that nothing agrees with go by
#define SETTLE_SURE 64u

ic_t instant_core;

typedef struct {
  spi_type *spi;
  dma_channel_type *dma;
  gpio_type *cs_port;
  volatile uint32_t *rst;
  uint32_t rst_bit;
  uint32_t cs; // select pin mask = interrupt line mask
} link_hw_t;

static const link_hw_t link_hw[IC_READERS] = {
    {SPI1, DMA1_CHANNEL1, GPIOA, &CRM->apb2rst, 1u << 12, 1u << 4},
    {SPI2, DMA1_CHANNEL2, GPIOB, &CRM->apb1rst, 1u << 14, 1u << 12},
    {SPI3, DMA1_CHANNEL3, GPIOA, &CRM->apb1rst, 1u << 15, 1u << 15},
};

static uint32_t link_ring[IC_READERS][RING_BYTES / 4];

typedef struct {
  volatile bool arming; // waiting for the pause between two frames
  uint8_t at;           // next frame to look at in the ring
  uint32_t seen;        // when a frame with a good CRC was last found
  uint32_t looked;      // when the ring was last looked at
  uint32_t came;        // ... and had new frames in it
  uint32_t frames;      // looked at so far
  uint32_t taken[PARTS]; // ... when the slots of each part were last taken
} link_state_t;
static link_state_t link_state[IC_READERS];
static inline void link_taken(link_state_t *s) {
  for (uint32_t h = 0; h < PARTS; h++)
    s->taken[h] = s->frames;
}
static bool link_on;

// The matrix' side
static bool link_columns_on; // the matrix has calibrated
// Readers that were there when it did. The keys of one that comes later have
// no rest value yet: they stay out of it until instant_link_new_reader has
// had them calibrated
static uint8_t link_known;
static uint32_t col_seq[COLUMNS], col_cycles[COLUMNS], col_due, col_done;
static uint8_t col_at;
static uint32_t live_set[IC_READERS]; // inputs of the keys it follows
static uint8_t live_reader;           // next to be looked at
static uint8_t live_left = IC_READERS; // readers left in this round
static uint32_t settle[IC_READERS]; // inputs of the keys that have to settle
static uint32_t settle_at[IC_READERS];
static uint32_t live_todo;            // inputs of live_reader left in it

//--------------------------------------------------------------------+
// The streams
//--------------------------------------------------------------------+

#define SPI_SLAVE_RX ((1u << 9) | (1u << 10)) // software select, held low; RX only
#define SPI_ON (1u << 6)
// Priority very high, byte to byte, memory up, round and round
#define DMA_RX ((3u << 12) | (1u << 7) | (1u << 5))

static inline void link_restart(uint32_t r) {
  const link_hw_t *const h = &link_hw[r];
  *h->rst |= h->rst_bit;
  h->dma->ctrl = 0;
  *h->rst &= ~h->rst_bit;
  h->dma->dtcnt = RING_BYTES;
  h->dma->ctrl = DMA_RX | 1u;
  h->spi->ctrl2 = 1u; // dmaren
  h->spi->ctrl1 = SPI_SLAVE_RX;
  h->spi->ctrl1 = SPI_SLAVE_RX | SPI_ON;
}

/**
 * The select went up: a frame has ended. Start afresh in the pause. If the
 * next frame has begun by the time that is done (this interrupt had to wait),
 * leave it on for the next pause.
 */
__attribute__((always_inline)) static inline void link_select_up(uint32_t r) {
  const link_hw_t *const h = &link_hw[r];
  EXINT->intsts = h->cs; // write 1 to clear
  if (!link_state[r].arming || !(h->cs_port->idt & h->cs))
    return;
  link_restart(r);
  if (!(h->cs_port->idt & h->cs))
    return;
  EXINT->inten &= ~h->cs;
  link_state[r].at = 0;
  // (What the ring still holds is from before)
  link_taken(&link_state[r]);
  __DMB();
  link_state[r].arming = false;
}

void EXINT4_IRQHandler(void) { link_select_up(0); }

void EXINT15_10_IRQHandler(void) {
  const uint32_t up = EXINT->intsts & EXINT->inten;
  if (up & link_hw[1].cs)
    link_select_up(1);
  if (up & link_hw[2].cs)
    link_select_up(2);
}

static void link_arm(uint32_t r) {
  link_state[r].arming = true;
  __DMB();
  EXINT->intsts = link_hw[r].cs;
  __disable_irq();
  EXINT->inten |= link_hw[r].cs;
  __enable_irq();
}

static void link_pin(gpio_type *port, uint32_t pin, uint32_t mode,
                     uint32_t pull, uint32_t mux) {
  port->pull = (port->pull & ~(3u << (2 * pin))) | (pull << (2 * pin));
  if (pin < 8)
    port->muxl = (port->muxl & ~(15u << (4 * pin))) | (mux << (4 * pin));
  else
    port->muxh =
        (port->muxh & ~(15u << (4 * (pin - 8)))) | (mux << (4 * (pin - 8)));
  port->cfgr = (port->cfgr & ~(3u << (2 * pin))) | (mode << (2 * pin));
}

void instant_link_init(void) {
  ic_init(&instant_core);
  link_crc_check();
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOC_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SCFG_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_DMA1_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI1_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI2_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI3_PERIPH_CLOCK, TRUE);

  // A reader without power leaves its wires floating: selects pulled up
  // (idle), clocks and data down
  link_pin(GPIOA, 4, 0, 1, 0);
  link_pin(GPIOB, 12, 0, 1, 0);
  link_pin(GPIOA, 15, 0, 1, 0);
  link_pin(GPIOA, 5, 2, 2, 5);
  link_pin(GPIOA, 7, 2, 2, 5);
  link_pin(GPIOB, 13, 2, 2, 5);
  link_pin(GPIOC, 3, 2, 2, 5);
  link_pin(GPIOC, 10, 2, 2, 6);
  link_pin(GPIOC, 12, 2, 2, 6);

  // Interrupt lines 4, 12 and 15 from ports A, B and A, on the rising edge
  SCFG->exintc2 &= ~0xFu;
  SCFG->exintc4 = (SCFG->exintc4 & ~0xF00Fu) | 1u;
  const uint32_t lines = link_hw[0].cs | link_hw[1].cs | link_hw[2].cs;
  EXINT->inten &= ~lines;
  EXINT->polcfg1 |= lines;
  EXINT->polcfg2 &= ~lines;

  dmamux_enable(DMA1, TRUE);
  dmamux_init(DMA1MUX_CHANNEL1, DMAMUX_DMAREQ_ID_SPI1_RX);
  dmamux_init(DMA1MUX_CHANNEL2, DMAMUX_DMAREQ_ID_SPI2_RX);
  dmamux_init(DMA1MUX_CHANNEL3, DMAMUX_DMAREQ_ID_SPI3_RX);
  for (uint32_t r = 0; r < IC_READERS; r++) {
    link_hw[r].dma->ctrl = 0;
    link_hw[r].dma->paddr = (uint32_t)&link_hw[r].spi->dt;
    link_hw[r].dma->maddr = (uint32_t)link_ring[r];
  }
  // (As urgent as USB, which never holds it up for long enough to matter:
  // a pause missed is one more frame)
  NVIC_SetPriority(EXINT4_IRQn, 0);
  NVIC_SetPriority(EXINT15_10_IRQn, 0);
  NVIC_EnableIRQ(EXINT4_IRQn);
  NVIC_EnableIRQ(EXINT15_10_IRQn);
}

void instant_link_start(void) {
  const uint32_t now = board_cycle_count();
  for (uint32_t r = 0; r < IC_READERS; r++) {
    link_state[r].seen = link_state[r].looked = now;
    instant_core.reader[r].counting = false;
    instant_core.reader[r].bad_run = 0;
    link_arm(r);
  }
  link_on = true;
}

void instant_link_stop(void) {
  link_on = false;
  for (uint32_t r = 0; r < IC_READERS; r++) {
    __disable_irq();
    EXINT->inten &= ~link_hw[r].cs;
    link_state[r].arming = false;
    __enable_irq();
    link_hw[r].spi->ctrl1 = 0;
    link_hw[r].dma->ctrl = 0;
    // (What is in the ring still is not looked at any more)
    link_state[r].at =
        (uint8_t)((RING_FRAMES - (link_hw[r].dma->dtcnt + 15u) / 16u) %
                  RING_FRAMES);
    link_taken(&link_state[r]);
    instant_core.reader[r].alive = false;
    instant_core.reader[r].counting = false;
  }
}

static bool link_usable(uint32_t r) {
  return instant_core.reader[r].alive &&
         (!link_columns_on || link_known >> r & 1u);
}

bool instant_link_new_reader(void) {
  if (!link_columns_on)
    return false;
  for (uint32_t r = 0; r < IC_READERS; r++)
    if (instant_core.reader[r].alive && !(link_known >> r & 1u))
      return true;
  return false;
}

void instant_link_calibrate(void) {
  link_columns_on = false;
  matrix_recalibrate(false);
}

static void link_let_go(uint32_t r) {
  if (!link_columns_on || !(link_known >> r & 1u))
    return;
  for (uint32_t i = 0; i < IC_INPUTS; i++) {
    const uint32_t k = ic_map[r][i];
    if (k >= NUM_KEYS)
      continue;
    ic_drop(&instant_core, k);
    instant_core.key[k].value = key_matrix[k].adc_rest_value;
    matrix_release_key((uint8_t)k);
  }
}

static void link_silent(uint32_t r) {
  ic_silence(&instant_core, r);
  link_let_go(r);
}

void instant_link_all_up(void) {
  for (uint32_t r = 0; r < IC_READERS; r++)
    link_let_go(r);
}

void instant_link_drop_silent(void) {
  for (uint32_t r = 0; r < IC_READERS; r++)
    if (!instant_core.reader[r].alive)
      link_silent(r);
}

// Frames of reader r have had a good CRC: that counts from when its newest one
// came (the slots in the ring are looked at up to INSTANT_SCAN_US later)
static inline void link_heard(uint32_t r) {
  ic_reader_t *const rd = &instant_core.reader[r];
  if (rd->checked) {
    rd->checked = false;
    rd->alive = true;
    link_state[r].seen = link_state[r].came;
  }
}

/** Reader r's new frames: up to `to` in the ring. `late`: only the last one */
__attribute__((noinline)) static void link_take(uint32_t r, uint32_t to,
                                                bool late, uint32_t now) {
  link_state_t *const s = &link_state[r];
  ic_reader_t *const rd = &instant_core.reader[r];
  if (late) {
    s->at = (uint8_t)((to + RING_FRAMES - 1u) % RING_FRAMES);
    link_taken(s);
  }
  // (In two goes when they run over the end of the ring)
  const uint32_t *const ring = link_ring[r];
  const uint32_t at = s->at;
  s->frames += (to - at) % RING_FRAMES;
  if (__builtin_expect(to < at && to, 0)) {
    ic_walk(&instant_core, r, &ring[at * 4u], &ring[RING_FRAMES * 4u]);
    ic_walk(&instant_core, r, ring, &ring[to * 4u]);
  } else {
    ic_walk(&instant_core, r, &ring[at * 4u],
            &ring[(to ? to : RING_FRAMES) * 4u]);
  }
  s->at = (uint8_t)to;
  s->came = now;
  link_heard(r);
  if (__builtin_expect(rd->bad_run >= IC_BAD_LIMIT && !rd->wrong_reader, 0)) {
    rd->bad_run = 0;
    rd->counting = false;
    rd->resyncs++;
    link_arm(r);
  }
}

// Reader r's frames that have come in
__attribute__((always_inline)) static inline void link_look(uint32_t r,
                                                            uint32_t now) {
  link_state_t *const s = &link_state[r];
  // (After a flash erase or another long stop: only the newest frame counts,
  // the ones the ring lost show as missed)
  const bool late = now - s->looked > RING_SAFE_CYCLES;
  s->looked = now;
  if (late)
    // (Not the reader's silence but this program's)
    s->seen = now;
  // (Asked before the DMA's place is read: the interrupt that ends it starts
  // the ring afresh)
  if (s->arming)
    return;
  __DMB();
  const uint32_t to =
      (RING_FRAMES - (link_hw[r].dma->dtcnt + 15u) / 16u) % RING_FRAMES;
  if (to != s->at)
    link_take(r, to, late, now);
}

void instant_link_poll(void) {
  if (!link_on)
    return;
  const uint32_t now = board_cycle_count();
  for (uint32_t r = 0; r < IC_READERS; r++)
    link_look(r, now);
}

// Whether each reader is still there: every column's turn
static void link_check(uint32_t now) {
  for (uint32_t r = 0; r < IC_READERS; r++)
    if (instant_core.reader[r].alive &&
        now - link_state[r].seen > SILENT_CYCLES &&
        now - link_state[r].looked <= RING_SAFE_CYCLES) {
      link_silent(r);
      // It may come back in the middle of anything
      if (!link_state[r].arming)
        link_arm(r);
    }
}

/**
 * The slots of a part of reader r's inputs, out of the frames that came since
 * the last time and are safe in the ring (two of each input when it is called
 * every INSTANT_SCAN_US). Right after link_look
 */
static void link_slots(uint32_t r, uint32_t part, uint32_t acc[PART_INPUTS]) {
  link_state_t *const s = &link_state[r];
  for (uint32_t i = 0; i < PART_INPUTS; i++)
    acc[i] = 0;
  if (s->arming)
    return;
  const uint32_t n = M_MIN(s->frames - s->taken[part], RING_LOOK);
  if (!n)
    return;
  s->taken[part] = s->frames;
  // The readers walk through the slot pairs in order, so the newest frame
  // tells where in the ring each one is (after a lost frame not all of them:
  // ic_slots looks at each frame's own number)
  const uint32_t *const ring = link_ring[r];
  const uint32_t newest = (s->at - 1u) % RING_FRAMES;
  uint32_t back = ((ring[newest * 4u + 2u] >> 16 & 15u) + 12u -
                   (part + 1u) * (PART_INPUTS / 2u) + 1u) % 12u;
  link_crc_mine();
  for (uint32_t j = 0; j < RING_LOOK; j += 12u)
#pragma GCC unroll 3
    for (uint32_t p = 0; p < PART_INPUTS / 2u; p++) {
      const uint32_t b = (back + p) % 12u + j;
      if (b < n)
        ic_slots(&instant_core, r, &ring[(newest - b) % RING_FRAMES * 4u],
                 (part + 1u) * (PART_INPUTS / 2u) - 1u - p,
                 &acc[(PART_INPUTS / 2u - 1u - p) * 2u]);
    }
  link_crc_back();
  link_heard(r);
}

bool instant_link_wait(uint32_t frames, uint32_t ms) {
  uint32_t from[IC_READERS];
  for (uint32_t r = 0; r < IC_READERS; r++)
    from[r] = instant_core.reader[r].good;
  const uint32_t start = board_cycle_count();
  for (;;) {
    instant_link_poll();
    bool all = true;
    for (uint32_t r = 0; r < IC_READERS; r++)
      all = all && instant_core.reader[r].good - from[r] >= frames;
    const bool end = all || board_cycle_count() - start > ms * 1000u * US;
    // The keys' readings are in no column's hands here
    for (uint32_t r = 0; r < IC_READERS; r++)
      for (uint32_t h = 0; h < PARTS; h++)
        if (end || link_state[r].frames - link_state[r].taken[h] >= 12u) {
          uint32_t acc[PART_INPUTS];
          link_slots(r, h, acc);
          for (uint32_t i = 0; i < PART_INPUTS; i++) {
            const uint32_t k = ic_map[r][h * PART_INPUTS + i];
            if (k < NUM_KEYS)
              ic_turn(&instant_core.key[k],
                      &instant_core.slot[r][h * PART_INPUTS + i], acc[i]);
          }
        }
    if (end)
      return all;
  }
}

//--------------------------------------------------------------------+
// Which way the keys go
//--------------------------------------------------------------------+

void instant_link_turn_all(bool falls) {
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    const uint32_t r = instant_core.reader_of[k];
    const uint32_t bit = 1u << instant_core.input_of[k];
    if (instant_core.flip_known[r] & bit)
      continue;
    if (((instant_core.reader[r].flip & bit) != 0) == falls)
      continue;
    ic_set_flip(&instant_core, k, falls);
    if (link_columns_on)
      matrix_mirror_key((uint8_t)k);
  }
}

static void link_turn(uint32_t k) {
  ic_reader_t *const rd = &instant_core.reader[instant_core.reader_of[k]];
  const bool falls = !(rd->flip >> instant_core.input_of[k] & 1u);
  ic_set_flip(&instant_core, k, falls);
  matrix_mirror_key((uint8_t)k);
  if (ic_flip_learned(&instant_core, k))
    instant_link_turn_all(falls);
  instant_polarity_save_later();
}

//--------------------------------------------------------------------+
// Analog API
//--------------------------------------------------------------------+

void analog_init(void) {
  instant_link_init();
  instant_board_start();
  // (Every key that has a reading has it now; the others stay at 0: no sensor,
  // for the matrix)
  col_due = board_cycle_count();
}

// A column's turn: the average of its keys' last readings
static void link_column(uint32_t now) {
  link_check(now);
  const uint32_t c = col_at, r = c % IC_READERS;
  link_look(r, now);
  const uint32_t from = c / IC_READERS * PART_INPUTS,
                 to = M_MIN(from + PART_INPUTS, IC_INPUTS);
  uint32_t acc[PART_INPUTS];
  link_slots(r, c / IC_READERS, acc);
  // (A silent reader's keys stay at the rest link_silent gave them)
  const bool usable = link_usable(r);
  // (Late ones count for the turns they should have been)
  const uint32_t turns = (now - col_cycles[c]) / (COLUMN_CYCLES * COLUMNS);
  for (uint32_t i = from; i < to; i++) {
    const uint32_t k = ic_map[r][i];
    if (k >= NUM_KEYS)
      continue;
    if (!usable) {
      ic_drop(&instant_core, k);
      continue;
    }
    ic_slot_t *const q = &instant_core.slot[r][i];
    ic_key_t *const y = &instant_core.key[k];
    ic_turn(y, q, acc[i - from]);
    if (!link_columns_on)
      continue;
    const key_state_t *const km = &key_matrix[k];
    q->wake = km->adc_filtered + IC_WAKE_COUNTS;
    const uint32_t rest = km->adc_rest_value;
    const ic_verdict_t is =
        __builtin_expect(ic_wrong_way(y, rest, turns), 0)
            ? ic_judge(&instant_core, k, rest)
            : ic_judge_up(&instant_core, y, k, rest, turns);
    if (__builtin_expect(is != IC_WAIT, 0)) {
      y->wrong = y->back = 0;
      if (is != IC_REST)
        link_turn(k);
      if (is != IC_TURN)
        matrix_rest_here((uint8_t)k, y->value);
    }
  }
  col_cycles[c] = now;
  col_seq[c]++;
  col_done++;
  col_at = (uint8_t)(c + 1u == COLUMNS ? 0 : c + 1u);
}

void analog_task(void) {
  // (With the matrix running, analog_live_take looks at every reader several
  // times as often as this is called)
  if (!link_columns_on)
    instant_link_poll();
  const uint32_t now = board_cycle_count();
  if ((int32_t)(now - col_due) >= 0) {
    // (Held up for longer than a column: no catching up)
    col_due = now - col_due > COLUMN_CYCLES ? now + COLUMN_CYCLES
                                            : col_due + COLUMN_CYCLES;
    link_column(now);
  }
}

uint16_t analog_read(uint8_t key) { return instant_core.key[key].value; }

uint32_t analog_num_keys(void) { return NUM_KEYS; }

uint32_t analog_frame_count(void) { return col_seq[COLUMNS - 1]; }

uint32_t analog_frame_cycles(void) { return col_cycles[COLUMNS - 1]; }

uint32_t analog_num_columns(void) { return COLUMNS; }

uint32_t analog_column_keys(uint32_t column, uint8_t *keys) {
  const uint32_t r = column % IC_READERS;
  uint32_t n = 0;
  for (uint32_t i = 0; i < IC_INPUTS; i++)
    if (i / PART_INPUTS == column / IC_READERS && ic_map[r][i] < NUM_KEYS)
      keys[n++] = ic_map[r][i];
  // (matrix_columns_init, at the end of the calibration)
  link_columns_on = true;
  if (instant_core.reader[r].alive)
    link_known |= (uint8_t)(1u << r);
  return n;
}

uint32_t analog_columns_done(void) { return col_done; }

uint32_t analog_column_seq(uint32_t column) { return col_seq[column]; }

uint32_t analog_column_cycles(uint32_t column) { return col_cycles[column]; }

void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  (void)every; // every frame, always
  uint32_t set[IC_READERS] = {0};
  for (uint32_t j = 0; j < n; j++)
    set[instant_core.reader_of[keys[j]]] |= 1u
                                            << instant_core.input_of[keys[j]];
  memcpy(live_set, set, sizeof(live_set));
}

// What input i's newest slot says, when that came after its last movement
static bool link_confirm(uint32_t r, uint32_t i) {
  link_state_t *const s = &link_state[r];
  ic_slot_t *const q = &instant_core.slot[r][i];
  if (s->frames - q->at < 12u || s->arming)
    return false;
  const uint32_t *const ring = link_ring[r];
  const uint32_t newest = (s->at - 1u) % RING_FRAMES;
  const uint32_t back =
      ((ring[newest * 4u + 2u] >> 16 & 15u) + 12u - i / 2u) % 12u;
  uint32_t acc[2] = {0, 0};
  link_crc_mine();
  ic_slots(&instant_core, r, &ring[(newest - back) % RING_FRAMES * 4u], i / 2u,
           acc);
  link_crc_back();
  if (!(acc[i % 2u] >> 16))
    return false;
  q->last = acc[i % 2u] & 0xFFFu;
  return true;
}

// The next reader's turn in a round: its new frames, then what moved
static void live_open(uint32_t now) {
  const uint32_t r = live_reader;
  link_look(r, now);
  ic_reader_t *const rd = &instant_core.reader[r];
  uint32_t todo = rd->moved;
  for (uint32_t m = todo; m; m &= m - 1u) {
    ic_slot_t *const q = &instant_core.slot[r][__builtin_ctz(m)];
    q->left = SETTLE_MOST;
    q->at = link_state[r].frames;
  }
  if (todo && !settle[r])
    settle_at[r] = now;
  settle[r] |= todo;
  if (__builtin_expect(settle[r] != 0, 0) &&
      now - settle_at[r] >= SETTLE_CYCLES) {
    settle_at[r] = now;
    for (uint32_t m = settle[r] & ~todo; m; m &= m - 1u) {
      const uint32_t i = (uint32_t)__builtin_ctz(m), k = ic_map[r][i];
      ic_slot_t *const q = &instant_core.slot[r][i];
      const int32_t off =
          k < NUM_KEYS
              ? (int32_t)(q->last ^ q->turn) - key_matrix[k].adc_filtered
              : 0;
      if (off * off > (int32_t)(SETTLE_SURE * SETTLE_SURE) &&
          !link_confirm(r, i))
        continue;
      if (q->left && off * off > (int32_t)(SETTLE_COUNTS * SETTLE_COUNTS)) {
        q->left--;
        todo |= 1u << i;
      } else {
        settle[r] &= ~(1u << i);
      }
    }
  }
  if (!todo)
    return;
  rd->moved = 0;
  live_todo = link_usable(r) ? todo : 0;
}

bool analog_live_take(analog_live_t *out) {
  // A round: what is in the ring now, each reader once. The frames that come
  // in while the matrix works on it are the next round's, so the main loop
  // goes on however fast they come. One key at a time, so that what it does
  // goes out before the next one is worked on
  for (;;) {
    const uint32_t r = live_reader;
    while (live_todo) {
      const uint32_t i = 31u - (uint32_t)__builtin_clz(live_todo);
      const uint32_t bit = 1u << i, k = ic_map[r][i];
      live_todo &= ~bit;
      if (k >= NUM_KEYS)
        continue;
      ic_slot_t *const q = &instant_core.slot[r][i];
      const uint32_t v = q->last ^ q->turn;
      // At rest until now: only when it has clearly moved
      if (!(live_set[r] & bit) && v <= q->wake)
        continue;
      instant_core.key[k].value = (uint16_t)v;
      out->raw16[0] = (uint16_t)(v * 16u);
      out->key[0] = (uint8_t)k;
      out->n = 1;
      out->cycles = link_state[r].looked;
      return true;
    }
    if (live_left == 0) {
      // (Ends here; the next call begins the next round)
      live_left = IC_READERS;
      return false;
    }
    live_left--;
    live_reader = (uint8_t)(r + 1u == IC_READERS ? 0 : r + 1u);
    if (link_on)
      live_open(board_cycle_count());
  }
}

bool analog_stalled(void) {
  // (While this program itself restarts them, held keys stay held)
  return instant_asleep() ||
         !(instant_restarting() || instant_core.reader[0].alive ||
           instant_core.reader[1].alive || instant_core.reader[2].alive);
}

uint32_t analog_fault_count(void) {
  uint32_t n = 0;
  for (uint32_t r = 0; r < IC_READERS; r++)
    n += instant_core.reader[r].resyncs + instant_core.reader[r].silences;
  return n > 0xFFFF ? 0xFFFF : n;
}

#endif
