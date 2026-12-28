/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

// Part of analog.c (ANALOG_HAS_LIVE): what the scan with three ADCs and the
// quick one (analog_quick.h) have in common for live readings. They define
// live_plan_t (what to convert, with `keys` and `key[]`), LIVE_RUNS (the
// scan that can is running), LIVE_CONVERSIONS of a key, and the limits of the
// check.

// "Always reading" (3.1, src/matrix.c "Live read"): a key that moves or is
// held is read again between the columns. A live reading is a column like any
// other: its lines selected, the whole settle time, the same conversions a key,
// only for the one to three keys of it that matter.
//
// It is checked all the time, on one key after the other: the key's own
// column has to read what the live readings before and after it say it should
// at that moment (analog_live_check). If it does not, there are no more live
// readings until the keyboard is plugged in again; the scan goes on as ever.
#define ADC_LIVE_COLUMNS 3
#define ADC_LIVE_RING 4u
typedef struct {
  live_plan_t plan;
  uint8_t column;
} adc_live_t;
// The columns with live keys (two sets: the one in use and the next), how
// many, and of those the ones with a key that moves (they come first)
static adc_live_t adc_live[2][ADC_LIVE_COLUMNS];
static volatile uint8_t adc_live_set, adc_live_n, adc_live_fast;
// A live reading after every so many columns; since the last one; whose turn
// it is; since the last held one
static uint8_t adc_live_every, adc_live_since, adc_live_turn, adc_live_held;
static uint8_t adc_live_wait;
// One is being read, and what (a copy: the main loop may change the set)
static volatile bool adc_live_now;
static adc_live_t adc_live_run;
// What came in (`analog_live_take`)
static analog_live_t adc_live_ring[ADC_LIVE_RING];
static volatile uint32_t adc_live_head;
static uint32_t adc_live_tail;
// The keys as handed over last
static uint8_t adc_live_keys[ANALOG_LIVE_KEYS], adc_live_count, adc_live_first;
// ... and where each is on the multiplexer: column * inputs + input
static uint8_t adc_live_at[ANALOG_LIVE_KEYS];
#define LIVE_NOWHERE 0xFF
_Static_assert(ANALOG_MAX_COLUMNS * ADC_NUM_MUX_INPUTS < LIVE_NOWHERE,
               "adc_live_at");
static uint32_t adc_live_columns;
// The check: the key (0xFF = the next one read), its live reading and its
// column's, when, and how far they were apart so far (sums of 3 conversions)
static volatile uint8_t adc_live_key = 0xFF, adc_live_own_column = 0xFF;
static uint8_t adc_live_pairs, adc_live_next;
static bool adc_live_got, adc_live_seen, adc_live_bad_once;
static volatile bool adc_live_bad;
static int32_t adc_live_was, adc_live_own, adc_live_diff;
static uint32_t adc_live_was_at, adc_live_own_at, adc_live_apart;
#define LIVE_CHECK_VISITS 16

static bool analog_live_plan(live_plan_t *p, uint32_t column, uint32_t inputs);

/**
 * @brief The column after `column` can wait: a live reading first?
 *
 * One with a key that moves, and every ANALOG_LIVE_FASTth time one that is
 * only held. Not a column that was just read or comes next.
 */
static __attribute__((noinline)) bool analog_live_due(uint32_t column,
                                                      uint32_t next) {
  const uint32_t n = adc_live_n, fast = adc_live_fast;
  if (++adc_live_since < adc_live_every)
    return false;
  const bool held = fast && fast < n && ++adc_live_wait >= ANALOG_LIVE_FAST;
  const uint32_t first = held ? fast : 0;
  const uint32_t many = held ? n - fast : fast ? fast : n;
  uint8_t *const turn = held ? &adc_live_held : &adc_live_turn;
  for (uint32_t i = 0; i < many; i++) {
    if (*turn >= many)
      *turn = 0;
    const adc_live_t *const l = &adc_live[adc_live_set][first + (*turn)++];
    if (l->column == column || l->column == next)
      continue;
    adc_live_run = *l;
    adc_live_since = 0;
    if (held)
      adc_live_wait = 0;
    return true;
  }
  return false;
}

/**
 * @brief The check of the live readings: this key has just been read live
 *
 * Its column was read between this reading and the one before: on the line
 * through the two, or one of them is wrong. (The noise and the way a finger
 * speeds up are a few counts, both ways; the limits are those of the scan's
 * own check.)
 */
static void analog_live_check(int32_t sum, uint32_t now) {
  if (adc_live_got && adc_live_seen) {
    const uint32_t span = now - adc_live_was_at;
    // (Under 0.8 ms: the product fits, 14 + 17 bits)
    if (span < 1u << 17) {
      const int32_t due =
          adc_live_was + (sum - adc_live_was) *
                             (int32_t)(adc_live_own_at - adc_live_was_at) /
                             (int32_t)span;
      const int32_t d = adc_live_own - due;
      adc_live_diff += d;
      adc_live_apart += (uint32_t)(d < 0 ? -d : d);
      if (++adc_live_pairs == LIVE_CHECK_VISITS) {
        const uint32_t worst =
            (uint32_t)(adc_live_diff < 0 ? -adc_live_diff : adc_live_diff);
        const uint32_t limit = LIVE_CHECK_VISITS * LIVE_CONVERSIONS;
        if (worst > LIVE_CHECK_DIFF * limit ||
            adc_live_apart > LIVE_CHECK_ROUGH * limit) {
          if (adc_live_bad_once || worst > LIVE_CHECK_GROSS * limit) {
            adc_live_bad = true;
            adc_live_n = 0;
          }
          // The same key once more
          adc_live_bad_once = true;
        } else {
          adc_live_bad_once = false;
          adc_live_key = adc_live_own_column = 0xFF;
        }
        adc_live_pairs = 0;
        adc_live_diff = 0;
        adc_live_apart = 0;
      }
    }
  }
  adc_live_got = true;
  adc_live_seen = false;
  adc_live_was = sum;
  adc_live_was_at = now;
}

/**
 * @brief The readings of `adc_live_run`, each key's conversions added up
 */
static void analog_live_out(const uint32_t *sum, uint32_t now) {
  const live_plan_t *const p = &adc_live_run.plan;
  analog_live_t *const out = &adc_live_ring[adc_live_head % ADC_LIVE_RING];
  out->cycles = now;
  out->n = p->keys;
  for (uint32_t i = 0; i < p->keys; i++) {
    const uint32_t v = sum[i] * 16u / LIVE_CONVERSIONS;
    out->key[i] = p->key[i];
#if defined(MATRIX_INVERT_ADC_VALUES)
    out->raw16[i] = (uint16_t)(ADC_MAX_VALUE * 16u - v);
#else
    out->raw16[i] = (uint16_t)v;
#endif
  }
  adc_live_head = adc_live_head + 1;
  // The check goes round: another key after each round
  // (Not one that has just left the list, whose reading was under way: it would
  // be waited for until the list changes again)
  if (adc_live_key == 0xFF) {
    const uint8_t key = p->key[adc_live_next++ % p->keys];
    for (uint32_t i = 0; i < adc_live_count; i++)
      if (adc_live_keys[i] == key) {
        adc_live_key = key;
        adc_live_own_column = adc_live_run.column;
        adc_live_got = false;
        break;
      }
  }
  for (uint32_t i = 0; i < p->keys; i++)
    if (p->key[i] == adc_live_key) {
      analog_live_check((int32_t)sum[i], now);
      break;
    }
}

uint32_t analog_live_columns(void) { return adc_live_n ? adc_live_columns : 0; }

/**
 * @brief Where a key is on the multiplexer (known when it was live already)
 */
static uint8_t analog_live_find(uint8_t key) {
  for (uint32_t i = 0; i < adc_live_count; i++)
    if (adc_live_keys[i] == key)
      return adc_live_at[i];
  for (uint32_t c = 0; c < MUX_STATES; c++)
    for (uint32_t k = 0; k < ADC_NUM_MUX_INPUTS; k++)
      if (MUX_KEY(c, k) == key + 1u)
        return (uint8_t)(c * ADC_NUM_MUX_INPUTS + k);
  return LIVE_NOWHERE;
}

void analog_live_fast(uint32_t n) { adc_live_first = (uint8_t)n; }

void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  static uint8_t fast_was;
  static bool none; // (no key of these is on the multiplexer: a knob's button)
  if (!LIVE_RUNS || adc_live_bad)
    n = 0;
  n = M_MIN(n, ANALOG_LIVE_KEYS);
  bool same = n == adc_live_count && adc_live_first == fast_was &&
              every == adc_live_every && (!n || adc_live_n || none);
  for (uint32_t i = 0; same && i < n; i++)
    same = keys[i] == adc_live_keys[i];
  if (same)
    return;
  // Columns, and which of their inputs, in the order of the keys
  uint8_t column[ADC_LIVE_COLUMNS], inputs[ADC_LIVE_COLUMNS];
  uint8_t in_column[ADC_LIVE_COLUMNS];
  uint8_t at[ANALOG_LIVE_KEYS];
  uint32_t used = 0, fast = 0, mask = 0;
  for (uint32_t i = 0; i < n; i++) {
    at[i] = analog_live_find(keys[i]);
    if (at[i] != LIVE_NOWHERE) {
      const uint32_t c = at[i] / ADC_NUM_MUX_INPUTS;
      uint32_t s = 0;
      while (s < used && column[s] != c)
        s++;
      if (s < ADC_LIVE_COLUMNS) {
        if (s == used) {
          used++;
          column[s] = (uint8_t)c;
          inputs[s] = in_column[s] = 0;
          mask |= 1u << c;
        }
        if (in_column[s] < 3) {
          in_column[s]++;
          inputs[s] |= (uint8_t)(1u << (at[i] - c * ADC_NUM_MUX_INPUTS));
        }
      }
    }
    if (i + 1 == adc_live_first)
      fast = used;
  }
  for (uint32_t i = 0; i < n; i++) {
    adc_live_keys[i] = keys[i];
    adc_live_at[i] = at[i];
  }
  adc_live_count = (uint8_t)n;
  none = LIVE_RUNS && !used;
  fast_was = adc_live_first;
  // Into the set that is not in use (a reading under way has its own copy)
  const uint32_t set = adc_live_set ^ 1u;
  for (uint32_t s = 0; s < used; s++) {
    adc_live[set][s].column = column[s];
    if (!analog_live_plan(&adc_live[set][s].plan, column[s], inputs[s]))
      used = 0; // (never: a whole column of these inputs could be planned)
  }
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  adc_live_set = (uint8_t)set;
  adc_live_fast = (uint8_t)M_MIN(fast, used);
  adc_live_every = (uint8_t)every;
  adc_live_n = (uint8_t)(LIVE_RUNS && !adc_live_bad ? used : 0);
  adc_live_columns = mask;
  bool checked = false;
  for (uint32_t s = 0; s < used; s++)
    for (uint32_t i = 0; i < adc_live[set][s].plan.keys; i++)
      checked |= adc_live[set][s].plan.key[i] == adc_live_key;
  if (!checked) {
    // (Its key is not read live any more)
    adc_live_key = adc_live_own_column = 0xFF;
    adc_live_pairs = 0;
    adc_live_diff = 0;
    adc_live_apart = 0;
    adc_live_bad_once = false;
  }
  __set_PRIMASK(primask);
}

bool analog_live_take(analog_live_t *out) {
  for (;;) {
    const uint32_t head = adc_live_head;
    if (head == adc_live_tail)
      return false;
    // (Behind: only the newest is of use)
    if (head - adc_live_tail > ADC_LIVE_RING - 1u)
      adc_live_tail = head - 1u;
    *out = adc_live_ring[adc_live_tail % ADC_LIVE_RING];
    __DMB();
    adc_live_tail++;
    // (Written over meanwhile: the next one)
    if (adc_live_head - adc_live_tail < ADC_LIVE_RING - 1u)
      return true;
  }
}
