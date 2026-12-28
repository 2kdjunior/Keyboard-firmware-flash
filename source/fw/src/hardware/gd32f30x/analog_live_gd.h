/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

// Part of analog.c of the two GigaDevice drivers (ANALOG_HAS_LIVE): "always
// reading" (3.2, src/matrix.c "Live read"), as on the STM32F405 driver, whose
// list, turns and check these are. A live reading is a whole column more: its
// address selected, the same settle time, the same sequence. Only the keys that
// matter are taken from it. It costs a sixteenth of a scan.
//
// The driver gives analog_input_value(i): input i of the sequence that is in,
// as adc_values has it.
typedef struct {
  uint8_t keys, key[3], input[3];
} live_plan_t;
#define MUX_KEY(c, i) (mux_input_matrix[c][i])
#define LIVE_RUNS 1
#define LIVE_CONVERSIONS 1
// Counts, on average over 16 readings. The settle time is the scan's own, so
// more than this says that something is wrong (stm32f405xx/analog.c)
#define LIVE_CHECK_DIFF 16
#define LIVE_CHECK_GROSS 60
#define LIVE_CHECK_ROUGH 60
#include "../stm32f405xx/analog_live.h"

static bool analog_live_plan(live_plan_t *p, uint32_t column, uint32_t inputs) {
  p->keys = 0;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++)
    if (inputs >> i & 1u && p->keys < 3) {
      p->input[p->keys] = (uint8_t)i;
      p->key[p->keys++] = (uint8_t)(MUX_KEY(column, i) - 1u);
    }
  return p->keys != 0;
}

/**
 * @brief A live reading is in: hand it over
 */
static __attribute__((noinline)) void analog_live_done(void) {
  adc_live_now = false;
  if (!adc_live_n)
    return;
  const live_plan_t *const p = &adc_live_run.plan;
  uint32_t v[3] = {0};
  for (uint32_t i = 0; i < p->keys; i++)
    v[i] = analog_input_value(p->input[i]);
  analog_live_out(v, board_cycle_count());
}

/**
 * @brief The column of the key that is being checked: its own reading
 */
static __attribute__((noinline)) void analog_live_own(uint32_t column) {
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++)
    if (MUX_KEY(column, i) == adc_live_key + 1u) {
      adc_live_own = (int32_t)analog_input_value(i);
      adc_live_own_at = board_cycle_count();
      adc_live_seen = true;
    }
}

void analog_scan_state(uint8_t *out) {
  out[0] = out[1] = ANALOG_SCAN_ONE;
  out[2] = out[3] = out[4] = 0;
  out[5] = ADC_SAMPLE_DELAY;
  out[6] = 1;
  out[7] = adc_live_bad ? ANALOG_SCAN_DIFFERS : 0;
}
