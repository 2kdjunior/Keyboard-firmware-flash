/*
 * On-keyboard Rapid Trigger +: the Pressure check floor test, its lights,
 * and the per-key switch. Cold path only (src/soul_floor.c). The 1 ms
 * held-key path in matrix.c is unchanged.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// Verdicts of the floor test, the same order as the program's Pressure check
enum {
  SOUL_FLOOR_WELL = 0,
  SOUL_FLOOR_WORKS = 1,
  SOUL_FLOOR_FIRM = 2,
  SOUL_FLOOR_STIFF = 3,
  SOUL_FLOOR_AGAIN = 4,
};

// up / light / normal / hard: ADC counts, newest last. Host tests call this
// with made-up readings.
uint8_t soul_floor_verdict(const uint16_t *up, uint8_t n_up,
                           const uint16_t *light, uint8_t n_light,
                           const uint16_t *normal, uint8_t n_normal,
                           const uint16_t *hard, uint8_t n_hard);

#if !defined(SOUL_FLOOR_HOST)
#include "soul_plus.h"
#include "soul_live.h"

// A board short of flash sets SOUL_FLOOR 0 in keyboard.json. Files with
// Rapid Trigger + already left out (SOUL_RTP 0) have no control either.
// A SOUL_LEAN build leaves the control out, including MCHOSE.
#if !defined(SOUL_FLOOR)
#if SOUL_RTP_ON && SOUL_LIVE_MENU && !defined(SOUL_LEAN)
#define SOUL_FLOOR 1
#else
#define SOUL_FLOOR 0
#endif
#endif

#if SOUL_FLOOR
void soul_floor_init(void);
void soul_floor_task(void);
void soul_floor_press(uint8_t key);
void soul_floor_release(uint8_t key);
bool soul_floor_capture(uint8_t key);
bool soul_floor_lit(void);
bool soul_floor_paint(uint8_t key, uint8_t rgb[3]);
#else
static inline void soul_floor_init(void) {}
static inline void soul_floor_task(void) {}
static inline void soul_floor_press(uint8_t key) { (void)key; }
static inline void soul_floor_release(uint8_t key) { (void)key; }
static inline bool soul_floor_capture(uint8_t key) {
  (void)key;
  return false;
}
static inline bool soul_floor_lit(void) { return false; }
static inline bool soul_floor_paint(uint8_t key, uint8_t rgb[3]) {
  (void)key;
  (void)rgb;
  return false;
}
#endif
#endif
