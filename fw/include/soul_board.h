/*
 * Soul board block: everything that differs between keyboards of the MadLions
 * V1 family (same chip, bootloader and column-scan wiring), kept in one block
 * of flash so the Soul HE program can fill it in for a keyboard from that
 * keyboard's own stock firmware, without compiling anything.
 *
 * The program finds the block by its magic, writes every field, and checks
 * the result before it installs anything. The layout is FIXED (packed, the
 * same in every build); app/boardpatch.mjs writes the same layout.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdint.h>

#define SOUL_BOARD_MAGIC "SOULBRD1"
#define SOUL_BOARD_MAX_KEYS 75
#define SOUL_BOARD_MAX_COLS 15
#define SOUL_BOARD_ROWS 5
#define SOUL_BOARD_LAYERS 4
#define SOUL_BOARD_NONE 255

typedef struct __attribute__((packed)) {
  char magic[8];          // "SOULBRD1"
  uint16_t size;          // sizeof(soul_board_t)
  uint16_t stock_pid;     // the keyboard's own USB product ID under its stock firmware
  uint16_t stock_boot;    // its MadLions updater's product ID
  uint8_t num_keys;       // must equal this build's NUM_KEYS
  uint8_t num_cols;       // column select lines in use (<= 15)
  uint8_t num_leds;       // must equal this build's RGB_NUM_LEDS
  uint8_t bootmagic_key;  // Esc: held at plug-in -> the MadLions updater
  uint8_t caps_key;       // Caps Lock light (255 = none)
  uint8_t key_a, key_d, key_w, key_s;  // Key Print's movement pairs (255 = none)
  uint8_t col_port[SOUL_BOARD_MAX_COLS];  // 0 = GPIOA ... 8 = GPIOI
  uint8_t col_pin[SOUL_BOARD_MAX_COLS];   // 0..15
  uint8_t row_channel[SOUL_BOARD_ROWS];   // ADC channel of each sensor row
  uint8_t matrix[SOUL_BOARD_MAX_COLS][SOUL_BOARD_ROWS];  // key per (column, row), 255 = none
  uint8_t key_slot[SOUL_BOARD_MAX_KEYS];  // stock matrix slot (row * num_cols + col) of each key
  uint8_t key_led[SOUL_BOARD_MAX_KEYS];   // LED of each key (255 = none)
  uint8_t led_matrix[SOUL_BOARD_ROWS][SOUL_BOARD_MAX_COLS];  // LED per (row, column)
  uint8_t led_point[SOUL_BOARD_MAX_KEYS][2];  // LED x, y (0..224, 0..64)
  uint8_t led_flag[SOUL_BOARD_MAX_KEYS];
  uint8_t keymap[SOUL_BOARD_LAYERS][SOUL_BOARD_MAX_KEYS];  // default keymap (libhmk codes)
  uint8_t key_pos[SOUL_BOARD_MAX_KEYS][3];  // key picture: x and width in 1/4 keys, row (for the app)
  char name[32];          // keyboard name, for the app
  uint32_t check;         // FNV-1a of everything above (so a damaged patch never runs)
} soul_board_t;

_Static_assert(sizeof(soul_board_t) == 8 + 2 * 3 + 9 + 15 * 2 + 5 + 75 + 75 * 2 + 75 + 75 * 2 + 75 + 300 + 75 * 3 + 32 + 4,
               "soul_board_t layout changed: update app/boardpatch.mjs");

extern const soul_board_t soul_board;

#include <stdbool.h>
// The block is filled in, matches this build and is undamaged
bool soul_board_ok(void);
