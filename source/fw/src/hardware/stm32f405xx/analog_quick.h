/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

// Part of analog.c (ADC_QUICK_SETTLE in the keyboard's config.h).
//
//--------------------------------------------------------------------+
// Shorter times that prove themselves (3.0)
//--------------------------------------------------------------------+
//
// The maker's firmware waits ADC_SAMPLE_DELAY after a column change and
// samples slowly: on the Keychron HE boards 40 us and 6 us a key, 85 us a
// column. Nobody has measured what these boards really need. So the keyboard
// measures it, at every start: it reads every key with the maker's times and
// then with each of the shorter ones (shortest first), and takes the first
// that gives the same readings:
//   - every key within QUICK_DIFF counts, and as quiet
//   - nothing left over from the column before, or from the input before in
//     the same column: the difference must not follow what was on the wire
//     before (at most 1/64 of it). The keys' own resting levels are apart
//     enough to see that; where they are not, nothing is proved and the
//     maker's times stay.
// While it plays, a column is read a second time every QUICK_PROOF_MS, after
// waiting the maker's whole time again and with the maker's sampling. A key
// that is held down shows there what it leaves on its neighbours. More than
// QUICK_PROOF_DIFF twice running and the maker's times are back until the
// keyboard is started again.
//
// The interrupts of the quick scan do without the HAL: one per settle time
// and one per column.

static const uint8_t quick_settle[] = ADC_QUICK_SETTLE;

#if ADC_OVERSAMPLE != 1 || ADC_NUM_RAW_INPUTS > 0
#error "ADC_QUICK_SETTLE: only for multiplexer boards with one sample a key"
#endif

// The ADC clock (ADC_CCR ADCPRE: 1 = APB2 / 4) and the sample time (SMPR: 2 =
// 28 cycles) of the quick scan
#define QUICK_ADCPRE 1u
#define QUICK_SMP 2u

#define QUICK_FRAMES 16u
#define QUICK_SKIP 3u
#define QUICK_TRIES 3u
#define QUICK_TIMEOUT_MS 20u
#define QUICK_DIFF 6u
#define QUICK_NOISE 3u
// Sum of the squared level steps the leak check needs (counts^2)
#define QUICK_STEPS 20000
#define QUICK_PROOF_MS 8u
#define QUICK_PROOF_VISITS 16
#define QUICK_PROOF_DIFF 8
#define QUICK_PROOF_GROSS 40

// Bit 0-6 of the settings the chain runs with: 0 = the maker's times, else
// quick_settle[n - 1]
static volatile uint8_t quick_on, quick_wanted;
static volatile bool quick_proving, quick_round_in;
static bool quick_bad_once;
static uint8_t quick_column, quick_visits, quick_why = ANALOG_SCAN_REFUSED;
static uint8_t quick_rounds, quick_worst4, quick_worst4_now;
static uint32_t quick_at, quick_cr2;
static int16_t quick_diff[ADC_NUM_MUX_INPUTS];

#if defined(ANALOG_HAS_LIVE)
// (for analog_live.h) Each key twice, in a buffer of their own
#define QUICK_LIVE_TIMES 2u
typedef struct {
  uint32_t sqr1, sqr3;
  uint8_t keys, key[3];
} live_plan_t;
static volatile uint16_t quick_live_buffer[3 * QUICK_LIVE_TIMES];
// The sequence of a whole column (as the HAL set it up)
static uint32_t quick_sqr1, quick_sqr3;
#define LIVE_RUNS quick_on
#define LIVE_CONVERSIONS QUICK_LIVE_TIMES
#define LIVE_CHECK_DIFF QUICK_PROOF_DIFF
#define LIVE_CHECK_GROSS QUICK_PROOF_GROSS
#define LIVE_CHECK_ROUGH QUICK_PROOF_GROSS
#include "analog_live.h"
#endif

// Clock, sample times and settle time for the next conversion. Only between
// two conversions.
static void analog_quick_times(uint32_t n) {
  const uint32_t us = n ? quick_settle[n - 1] : ADC_SAMPLE_DELAY;
  // (HAL macros: ADC_CLOCK_PRESCALER is the CCR bits, ADC_NUM_SAMPLE_CYCLES
  // the SMPR value)
  ADC->CCR = (ADC->CCR & ~ADC_CCR_ADCPRE) |
             (n ? QUICK_ADCPRE << ADC_CCR_ADCPRE_Pos : ADC_CLOCK_PRESCALER);
  const uint32_t smp = n ? QUICK_SMP : ADC_NUM_SAMPLE_CYCLES;
  // Every channel the same: only the ones in the sequence matter
  ADC1->SMPR1 = 0x1249249u * smp & 0x07FFFFFFu;
  ADC1->SMPR2 = 0x9249249u * smp;
  TIM10->ARR = F_CPU / 1000000 * us - 1;
#if defined(ADC_MUX_SHIFT_REGISTER)
  mux_shift_quick = n != 0;
#endif
}

// The matrix has worked on this column last (analog_column_worked), or it does
// not work by column now: no pace (the check at the start needs the settle
// time it says). `quick_works`: it has since column 0.
#define QUICK_NONE 0xFF
#define QUICK_BEHIND 2u
static volatile uint8_t quick_worked = QUICK_NONE;
static volatile bool quick_works;

void analog_column_worked(uint32_t column) {
  quick_worked = (uint8_t)column;
  quick_works = true;
}

/**
 * @brief Pace (3.1): does the main loop keep up?
 *
 * The key work of a column takes about as long as reading one on a 72 MHz
 * chip. When it takes a little longer, the main loop falls back until it is a
 * whole scan behind, and stays there: every key half a millisecond late. So
 * when it is more than QUICK_BEHIND columns behind, the next column gets
 * twice the settle time.
 */
static void analog_quick_pace(uint32_t column) {
  const uint32_t us = quick_settle[quick_on - 1];
  if (column == 0) {
    if (!quick_works)
      quick_worked = QUICK_NONE;
    quick_works = false;
  }
  const uint32_t w = quick_worked;
  const uint32_t behind = w == QUICK_NONE ? 0
                          : column >= w   ? column - w
                                          : column + MUX_STATES - w;
  TIM10->ARR = F_CPU / 1000000 * (behind > QUICK_BEHIND ? 2 * us : us) - 1;
}

/**
 * @brief The column selected settles, then it is read (no HAL)
 */
static void analog_quick_settle(void) {
  TIM10->CNT = 0;
  TIM10->CR1 = TIM_CR1_CEN;
}

#if defined(ANALOG_HAS_LIVE)
static bool analog_live_plan(live_plan_t *p, uint32_t column,
                             uint32_t inputs) {
  p->keys = 0;
  p->sqr3 = 0;
  uint32_t bits = 0;
  for (uint32_t t = 0; t < QUICK_LIVE_TIMES; t++)
    for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++)
      if (inputs >> i & 1) {
        if (!t) {
          if (p->keys == 3)
            return false;
          p->key[p->keys++] = (uint8_t)(MUX_KEY(column, i) - 1);
        }
        p->sqr3 |= (uint32_t)MUX_CH(i) << bits;
        bits += 5;
      }
  p->sqr1 = (p->keys * QUICK_LIVE_TIMES - 1u) << ADC_SQR1_L_Pos;
  return p->keys != 0;
}

/**
 * @brief From one column to any other
 *
 * Forwards the 1 walks on, backwards it starts again from the clear. The
 * columns on the way are driven for half a microsecond each.
 */
static __attribute__((noinline)) void analog_quick_walk(uint32_t from,
                                                        uint32_t to) {
#if defined(ADC_MUX_SHIFT_REGISTER)
  if (to < from) {
    analog_mux_select(0);
    from = 0;
  }
  analog_shift_pin(ADC_MUX_SHIFT_DS_PORT, ADC_MUX_SHIFT_DS_PIN, false);
  for (; from < to; from++) {
    analog_shift_pin(ADC_MUX_SHIFT_CP_PORT, ADC_MUX_SHIFT_CP_PIN, true);
    analog_shift_pin(ADC_MUX_SHIFT_CP_PORT, ADC_MUX_SHIFT_CP_PIN, false);
  }
#else
  (void)from;
  analog_mux_select(to);
#endif
}

/**
 * @brief What the ADC converts next, and where to (between two columns, the
 * ADC and its stream idle)
 *
 * @return false when the stream did not stop
 */
static bool analog_quick_sequence(uint32_t sqr1, uint32_t sqr3,
                                  volatile uint16_t *to, uint32_t n) {
  DMA2_Stream0->CR &= ~DMA_SxCR_EN;
  for (uint32_t w = 0; DMA2_Stream0->CR & DMA_SxCR_EN; w++)
    if (w == 100)
      return false;
  // (Stopping it can raise its flags)
  DMA2->LIFCR = DMA_LIFCR_CFEIF0 | DMA_LIFCR_CDMEIF0 | DMA_LIFCR_CTEIF0 |
                DMA_LIFCR_CHTIF0 | DMA_LIFCR_CTCIF0;
  ADC1->SQR1 = sqr1;
  ADC1->SQR3 = sqr3;
  DMA2_Stream0->M0AR = (uint32_t)to;
  DMA2_Stream0->NDTR = n;
  DMA2_Stream0->CR |= DMA_SxCR_EN;
  return true;
}

/**
 * @brief A live reading is in: the scan goes on, and the reading out
 */
static __attribute__((noinline)) void analog_live_done(void) {
  const uint32_t now = board_cycle_count();
  const live_plan_t *const p = &adc_live_run.plan;
  adc_live_now = false;
  analog_quick_walk(adc_live_run.column, current_mux_channel);
  if (!analog_quick_sequence(quick_sqr1, quick_sqr3, adc_buffer,
                             ADC_NUM_MUX_INPUTS)) {
    analog_restart();
    return;
  }
  analog_quick_settle();
  uint32_t sum[3];
  for (uint32_t i = 0; i < p->keys; i++)
    sum[i] = (uint32_t)quick_live_buffer[i] + quick_live_buffer[i + p->keys];
  analog_live_out(sum, now);
}
#endif

/**
 * @brief Take the chain over from the HAL (in its ADC interrupt, the next
 * column selected and its timer started)
 */
static void analog_quick_enter(void) {
  TIM10->CR1 = 0;
  TIM10->SR = 0;
  TIM10->DIER = TIM_DIER_UIE;
  quick_cr2 = ADC1->CR2 & ~(ADC_CR2_DMA | ADC_CR2_DDS | ADC_CR2_SWSTART);
  // The stream is circular: it is ready for the next column by itself
  ADC1->CR2 = quick_cr2;
#if defined(ANALOG_HAS_LIVE)
  quick_sqr1 = ADC1->SQR1;
  quick_sqr3 = ADC1->SQR3;
#endif
  quick_on = quick_wanted;
  analog_quick_times(quick_on);
  analog_quick_settle();
}

/**
 * @brief Give it back (analog_restart: interrupts off, everything stopped)
 */
static void analog_quick_leave(void) {
  quick_wanted = 0;
  if (!quick_on)
    return;
  quick_on = 0;
  if (quick_why == ANALOG_SCAN_OK)
    quick_why = ANALOG_SCAN_STOPPED;
  quick_proving = false;
  quick_round_in = false;
  // Off and on: a conversion under way ends here (the settle time that comes
  // now is far longer than the ADC needs to be ready again)
  ADC1->CR2 = 0;
#if defined(ANALOG_HAS_LIVE)
  adc_live_n = 0;
  if (adc_live_now) {
    adc_live_now = false;
    analog_quick_walk(adc_live_run.column, current_mux_channel);
  }
  ADC1->SQR1 = quick_sqr1;
  ADC1->SQR3 = quick_sqr3;
#endif
  analog_quick_times(0);
  ADC1->CR2 = quick_cr2;
}

/**
 * @brief The settle time is over
 */
static void analog_quick_start(void) {
  if (!(TIM10->SR & TIM_SR_UIF))
    return;
  TIM10->CR1 = 0;
  TIM10->SR = 0;
  ADC1->CR2 = quick_cr2 | ADC_CR2_DMA | ADC_CR2_SWSTART;
}

static inline void analog_column_in(uint32_t column);

/**
 * @brief A column is read
 */
static void analog_quick_done(void) {
  const uint32_t flags = DMA2->LISR;
  DMA2->LIFCR = DMA_LIFCR_CFEIF0 | DMA_LIFCR_CDMEIF0 | DMA_LIFCR_CTEIF0 |
                DMA_LIFCR_CHTIF0 | DMA_LIFCR_CTCIF0;
  if ((flags & (DMA_LISR_TCIF0 | DMA_LISR_TEIF0 | DMA_LISR_DMEIF0)) !=
      DMA_LISR_TCIF0) {
    if (flags & (DMA_LISR_TEIF0 | DMA_LISR_DMEIF0))
      analog_restart();
    // (else: the end of an interrupt already served)
    return;
  }
  // No more DMA requests until the next start (which also starts them over)
  ADC1->CR2 = quick_cr2;
  ADC1->SR = 0;
#if defined(ANALOG_HAS_LIVE)
  if (adc_live_now) {
    analog_live_done();
    return;
  }
#endif
  const uint32_t column = current_mux_channel;
  const uint32_t next = column + 1 == MUX_STATES ? 0 : column + 1;

  if (quick_proving) {
    // The second reading, with the maker's times: compared, and on
    quick_proving = false;
    analog_quick_times(quick_on);
    current_mux_channel = (uint8_t)next;
    analog_mux_select(next);
    analog_quick_settle();
    for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
      const uint16_t key = MUX_KEY(column, i);
      if (key)
        quick_diff[i] =
            (int16_t)(quick_diff[i] + adc_buffer[i] - adc_values[key - 1]);
    }
    if (++quick_visits == QUICK_PROOF_VISITS)
      quick_round_in = true;
    analog_column_in(column);
    return;
  }

  // The next column first: it settles while this one is worked on
  const bool prove =
      column == quick_column && !quick_round_in &&
      board_cycle_count() - quick_at >= F_CPU / 1000 * QUICK_PROOF_MS;
  if (prove) {
    quick_proving = true;
    quick_at = board_cycle_count();
    analog_quick_times(0);
  } else {
    current_mux_channel = (uint8_t)next;
#if defined(ANALOG_HAS_LIVE)
    if (adc_live_n && analog_live_due(column, next)) {
      adc_live_now = true;
      analog_quick_walk(column, adc_live_run.column);
      if (!analog_quick_sequence(adc_live_run.plan.sqr1, adc_live_run.plan.sqr3,
                                 quick_live_buffer,
                                 adc_live_run.plan.keys * QUICK_LIVE_TIMES)) {
        analog_restart();
        return;
      }
    } else
#endif
      analog_mux_select(next);
    analog_quick_pace(column);
  }
  analog_quick_settle();
  // (adc_buffer is written again after the settle time at the earliest)
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint16_t key = MUX_KEY(column, i);
    if (key)
      adc_values[key - 1] = adc_buffer[i];
  }
#if defined(ANALOG_HAS_LIVE)
  if (column == adc_live_own_column)
    for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++)
      if (MUX_KEY(column, i) == adc_live_key + 1u) {
        adc_live_own = (int32_t)(adc_buffer[i] * LIVE_CONVERSIONS);
        adc_live_own_at = board_cycle_count();
        adc_live_seen = true;
      }
#endif
  // (a column that is read again counts when that is done)
  if (!prove)
    analog_column_in(column);
}

/**
 * @brief A column has been read QUICK_PROOF_VISITS times both ways (main loop)
 */
static void analog_quick_judge(void) {
  uint32_t worst = 0;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const int32_t d = quick_diff[i];
    worst = M_MAX(worst, (uint32_t)(d < 0 ? -d : d));
    quick_diff[i] = 0;
  }
  quick_worst4_now = (uint8_t)M_MAX(
      quick_worst4_now, M_MIN(worst * 4u / QUICK_PROOF_VISITS, 255u));
  if (worst > QUICK_PROOF_DIFF * QUICK_PROOF_VISITS) {
    if (quick_bad_once || worst > QUICK_PROOF_GROSS * QUICK_PROOF_VISITS) {
      quick_worst4 = quick_worst4_now;
      quick_why = ANALOG_SCAN_DIFFERS;
      analog_restart();
      return;
    }
    quick_bad_once = true;
  } else {
    quick_bad_once = false;
    if (++quick_column == MUX_STATES) {
      quick_column = 0;
      quick_worst4 = quick_worst4_now;
      quick_worst4_now = 0;
      if (quick_rounds < 255)
        quick_rounds++;
    }
  }
  quick_visits = 0;
  quick_round_in = false;
}

typedef struct {
  uint16_t sum[NUM_KEYS];   // QUICK_FRAMES readings (12 bits each: they fit)
  uint16_t rough[NUM_KEYS]; // sum of the changes from one to the next
} quick_read_t;

__attribute__((noinline)) static bool analog_quick_measure(quick_read_t *m) {
  memset(m, 0, sizeof(*m));
  uint16_t before[NUM_KEYS];
  uint32_t frame = adc_frame_count;
  for (uint32_t f = 0; f < QUICK_SKIP + QUICK_FRAMES; f++) {
    const uint32_t start = board_cycle_count();
    while (adc_frame_count == frame)
      if (board_cycle_count() - start > F_CPU / 1000 * QUICK_TIMEOUT_MS)
        return false;
    frame = adc_frame_count;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint16_t v = adc_values[i];
      if (f >= QUICK_SKIP)
        m->sum[i] = (uint16_t)(m->sum[i] + v);
      if (f > QUICK_SKIP)
        m->rough[i] = (uint16_t)M_MIN(
            m->rough[i] + (uint32_t)(v > before[i] ? v - before[i]
                                                   : before[i] - v),
            UINT16_MAX);
      before[i] = v;
    }
  }
  return true;
}

/**
 * @brief Whether `q` follows what was on the wire before the key: the column
 * before on the same input (`side` 0), or the input before in the sequence
 * (`side` 1)
 */
static bool analog_quick_leaks(const quick_read_t *s, const quick_read_t *q,
                               uint32_t side) {
  int64_t along = 0, steps = 0;
  for (uint32_t c = 0; c < MUX_STATES; c++)
    for (uint32_t i = side; i < ADC_NUM_MUX_INPUTS; i++) {
      const uint16_t key = MUX_KEY(c, i);
      const uint16_t was =
          side ? MUX_KEY(c, i - 1)
               : MUX_KEY(c ? c - 1 : MUX_STATES - 1, i);
      if (!key || !was)
        continue;
      const int32_t step =
          ((int32_t)s->sum[was - 1] - s->sum[key - 1]) / (int32_t)QUICK_FRAMES;
      along += (int64_t)((int32_t)q->sum[key - 1] - s->sum[key - 1]) * step;
      steps += (int64_t)step * step;
    }
  if (steps < QUICK_STEPS)
    // Too alike to tell
    return true;
  if (along < 0)
    along = -along;
  return along * 64 > steps * (int32_t)QUICK_FRAMES;
}

/**
 * @brief Find the shortest times that read right (end of analog_init)
 *
 * 25 ms for the maker's times and 10 ms for each of the others. The rest and
 * the travel are calibrated afterwards, with the times that stay.
 */
__attribute__((noinline)) static void analog_quick_boot(void) {
  quick_read_t slow, fast;
  for (uint32_t t = 0; t < QUICK_TRIES; t++)
    for (uint32_t n = 1; n <= sizeof(quick_settle); n++) {
      if (n == 1 && !analog_quick_measure(&slow))
        return;
      const uint32_t primask = __get_PRIMASK();
      __disable_irq();
      if (quick_on) {
        // (the next one: from one quick setting to the next, between two
        // conversions)
        quick_wanted = 0;
        analog_restart();
      }
      quick_wanted = (uint8_t)n;
      __set_PRIMASK(primask);
      bool same = analog_quick_measure(&fast) && quick_on == n;
      for (uint32_t i = 0; same && i < NUM_KEYS; i++) {
        const uint32_t d = fast.sum[i] > slow.sum[i] ? fast.sum[i] - slow.sum[i]
                                                     : slow.sum[i] - fast.sum[i];
        same = d <= QUICK_DIFF * QUICK_FRAMES &&
               fast.rough[i] <= 2u * slow.rough[i] + QUICK_NOISE * QUICK_FRAMES;
      }
      if (same && !analog_quick_leaks(&slow, &fast, 0) &&
          !analog_quick_leaks(&slow, &fast, 1)) {
        quick_why = ANALOG_SCAN_OK;
        quick_at = board_cycle_count();
        analog_faults = 0;
        return;
      }
      if (n == sizeof(quick_settle)) {
        // None: the maker's times, and once more (a key moved just then?)
        const uint32_t p = __get_PRIMASK();
        __disable_irq();
        quick_wanted = 0;
        analog_restart();
        __set_PRIMASK(p);
      }
    }
  // (tries are not faults)
  analog_faults = 0;
}
