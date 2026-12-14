/*
 * The board block (see include/soul_board.h). In the generic Soul V1 build it
 * holds no keys until the Soul HE program fills it in; in a board's own build
 * it is filled from that board's tables so both read the same.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include <stddef.h>

#if defined(SOUL_BOARD_BLOCK)
#include "soul_board.h"

__attribute__((used, aligned(4), section(".rodata.soul_board")))
const soul_board_t soul_board = {
    .magic = SOUL_BOARD_MAGIC,
    .size = sizeof(soul_board_t),
    // The key and LED counts of this build, so the program can tell which
    // build it is filling in; the check word stays 0 until it is filled in
    .num_keys = NUM_KEYS,
    .num_leds = RGB_NUM_LEDS,
    .num_cols = 0,
    .bootmagic_key = SOUL_BOARD_NONE,
    .caps_key = SOUL_BOARD_NONE,
    .key_a = SOUL_BOARD_NONE, .key_d = SOUL_BOARD_NONE,
    .key_w = SOUL_BOARD_NONE, .key_s = SOUL_BOARD_NONE,
    .matrix = {[0 ... SOUL_BOARD_MAX_COLS - 1] = {[0 ... SOUL_BOARD_ROWS - 1] = SOUL_BOARD_NONE}},
    .key_led = {[0 ... SOUL_BOARD_MAX_KEYS - 1] = SOUL_BOARD_NONE},
    .led_matrix = {[0 ... SOUL_BOARD_ROWS - 1] = {[0 ... SOUL_BOARD_MAX_COLS - 1] = SOUL_BOARD_NONE}},
    .key_slot = {[0 ... SOUL_BOARD_MAX_KEYS - 1] = SOUL_BOARD_NONE},
    .name = "Soul V1 (not set up)",
};

// Pins a column line must never drive: SWD (PA13, PA14), USB (PB14, PB15),
// the LED data line (PC9)
static bool soul_pin_reserved(uint8_t port, uint8_t pin) {
  return (port == 0 && (pin == 13 || pin == 14)) ||
         (port == 1 && (pin == 14 || pin == 15)) || (port == 2 && pin == 9);
}

bool soul_board_ok(void) {
  // The program changes the block after the build: hide its build-time
  // contents from the compiler, or it folds this whole check to "false"
  const soul_board_t *b = &soul_board;
  __asm__("" : "+r"(b));
  if (b->num_keys != NUM_KEYS || b->num_cols == 0 ||
      b->num_cols > SOUL_BOARD_MAX_COLS || b->num_leds != RGB_NUM_LEDS ||
      b->size != sizeof(soul_board_t))
    return false;
  // Columns: GPIOA..GPIOD only (the clocks this build turns on), each pin once
  for (uint32_t c = 0; c < b->num_cols; c++) {
    if (b->col_port[c] > 3 || b->col_pin[c] > 15 ||
        soul_pin_reserved(b->col_port[c], b->col_pin[c]))
      return false;
    for (uint32_t d = 0; d < c; d++)
      if (b->col_port[c] == b->col_port[d] && b->col_pin[c] == b->col_pin[d])
        return false;
  }
  for (uint32_t r = 0; r < SOUL_BOARD_ROWS; r++)
    if (b->row_channel[r] >= ADC_NUM_CHANNELS)
      return false;
  // Every key exactly once in the matrix, nothing on unused columns
  uint8_t seen[SOUL_BOARD_MAX_KEYS] = {0};
  for (uint32_t c = 0; c < SOUL_BOARD_MAX_COLS; c++)
    for (uint32_t r = 0; r < SOUL_BOARD_ROWS; r++) {
      const uint8_t k = b->matrix[c][r];
      if (k == SOUL_BOARD_NONE)
        continue;
      if (k >= NUM_KEYS || c >= b->num_cols || seen[k]++)
        return false;
    }
  for (uint32_t k = 0; k < NUM_KEYS; k++)
    if (!seen[k] || (b->key_led[k] != SOUL_BOARD_NONE && b->key_led[k] >= RGB_NUM_LEDS))
      return false;
  for (uint32_t r = 0; r < SOUL_BOARD_ROWS; r++)
    for (uint32_t c = 0; c < SOUL_BOARD_MAX_COLS; c++)
      if (b->led_matrix[r][c] != SOUL_BOARD_NONE && b->led_matrix[r][c] >= RGB_NUM_LEDS)
        return false;
  // FNV-1a over everything before the check word (app/boardpatch.mjs does the same)
  const uint8_t *p = (const uint8_t *)b;
  uint32_t h = 2166136261u;
  for (uint32_t i = 0; i < offsetof(soul_board_t, check); i++)
    h = (h ^ p[i]) * 16777619u;
  return h == b->check;
}
#endif
