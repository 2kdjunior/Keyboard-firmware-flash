/*
 * On-keyboard rest-trust at plug-in. After calibration the lights show which
 * keys do not rest at 0. Lowest point and shallow fire stay off until every
 * key rests at 0. Cold path only. Uses adc_rest_value, matrix_distance,
 * REST_HELD and REST_MOVED.
 *
 * A board gets this only when keyboard.json sets SOUL_REST 1.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#if !defined(SOUL_REST)
#define SOUL_REST 0
#endif

// Host tests pass made-up rest records. Travel 0 is rest at 0.
static inline bool soul_rest_key_ok(uint16_t rest, uint8_t travel, uint8_t flags) {
  if (rest < 64 || rest > 4095 - 64)
    return false;
  if (flags & (1u | 2u)) // MATRIX_REST_MOVED | MATRIX_REST_HELD
    return false;
  return travel == 0;
}

#if SOUL_REST
void soul_rest_restart(void);
void soul_rest_task(void);
bool soul_rest_trusted(void);
bool soul_rest_lit(void);
bool soul_rest_paint(uint8_t key, uint8_t rgb[3]);
#else
static inline void soul_rest_restart(void) {}
static inline void soul_rest_task(void) {}
static inline bool soul_rest_trusted(void) { return true; }
static inline bool soul_rest_lit(void) { return false; }
static inline bool soul_rest_paint(uint8_t key, uint8_t rgb[3]) {
  (void)key;
  (void)rgb;
  return false;
}
#endif
