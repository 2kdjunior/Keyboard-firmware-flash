// MAD68 one-key sensor recorder. GPL-3.0-or-later.
#pragma once
#include "common.h"

#if defined(SOUL_RAW_TRACE)
typedef struct {
  uint32_t us, seq;
  uint16_t adc[3], input, filtered, rest, bottom;
  uint8_t raw_travel, travel, flags, guard, floor, column;
} soul_raw_row_t;
_Static_assert(sizeof(soul_raw_row_t) == 28, "raw trace packet layout");

// Main loop only. 255 disables collection, including while frozen.
extern uint8_t soul_raw_key;
bool soul_raw_command(const uint8_t *in, uint8_t *out);
soul_raw_row_t *soul_raw_begin(uint32_t us);
void soul_raw_commit(soul_raw_row_t *row);

// The ADC driver keeps only the latest triple for the armed key.
bool soul_raw_watch(uint8_t key);
void soul_raw_sample(uint8_t key, soul_raw_row_t *row);
#endif
