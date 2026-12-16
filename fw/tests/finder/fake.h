/*
 * Pretend keyboards for the universal key finder test. See fake.c.
 */
#pragma once
#include "soul_wiring.h"

#define MAX_FAKE_KEYS 128

typedef struct {
  const char *name;
  bool (*usable)(uint8_t p);
  int (*drive)(uint8_t p); // -1 = nothing drives it, else 0..4095
  void (*changed)(void);   // after any pin change
  void (*reset)(void);     // power-up state
  uint8_t nch;
  const uint8_t *adc_pin;  // channel -> pin
  int nkeys;
  // Pins held at a level through a resistor (NULL = none): -1 = not held,
  // 0 / 1 = the weak pulls and floating read that level; push-pull wins (not
  // contention)
  int (*held)(uint8_t p);
  // What a held pin's ADC reads in a pin mode (NULL / -1: the rail, or the
  // push-pull level)
  int (*held_adc)(uint8_t p, uint8_t mode);
} board_t;

extern uint8_t pin_mode[SW_MAX_PINS];
extern int contention, forbidden;
// sw_hw_drive_test calls, and those on a pin something else drives (a
// microsecond fight: allowed, counted, not contention)
extern int drive_tests, brief_fights;
extern uint32_t now_us;
extern const board_t *board;
extern int press[MAX_FAKE_KEYS]; // 0..100 % travel, by physical key

extern const board_t board_ry, board_v2, board_keychron, board_v1,
    board_woot80, board_bank, board_noreset, board_nuphy, board_he16,
    board_rypower, board_rydrive, board_rydriveadc, board_rycountadc,
    board_rymuxgnd;

void reset_chip(const board_t *b);
void fake_set_phase(int phase);
