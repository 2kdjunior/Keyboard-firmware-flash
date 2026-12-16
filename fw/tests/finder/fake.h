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
  // Channels whose pin has a high source impedance (bit per channel): while
  // the chip does not drive the pin, a conversion keeps FAKE_GHOST_PCT % of
  // the last conversion's difference (the ADC's sampling capacitor, as the
  // X68 HE's PA0 PA3 PC3 show: ~100 read ~590 right after a ~2400 sensor)
  uint16_t ghost;
  // The same decided per conversion (NULL: only `ghost`): ryrows' inputs
  // while none of their sensors has power
  bool (*ghost_fn)(uint8_t ch);
} board_t;
#define FAKE_GHOST_PCT 21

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
    board_rymuxgnd, board_rysettle, board_ryrows;
// ryrows: times a row power switch was driven push-pull (never allowed: the
// finder and the scan only pull them)
extern int fake_row_pushed;

void reset_chip(const board_t *b);
void fake_set_phase(int phase);
