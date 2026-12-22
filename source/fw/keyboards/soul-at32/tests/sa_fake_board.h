/*
 * Pretend AT32F405 keyboards for the Soul AT32 PC tests (sa_host_test.c,
 * sa_bridge.c). Implements include/soul_at32_hw.h.
 */
#pragma once
#include "soul_at32.h"
#include "soul_at32_hw.h"

#define R_COLS 14
#define R_ROWS 8

typedef struct {
  const char *name;
  void (*changed)(void);
  uint16_t (*adc)(uint8_t ch);
} model_t;

extern uint8_t pin_mode[96];
extern int ext[96];
extern int contention, forbidden, commits;
extern int drive_tests, brief_fights; // sa_hw_drive_test calls / against ext[]
extern int drive_samples;              // sa_hw_drive_sample calls
extern int delay_count[256];           // sa_hw_delay_us calls by length
extern int noisy_ch; // an ADC channel another chip drives up and down (-1)
extern uint8_t page[SA_PAGE_SIZE], wire_page[SA_PAGE_SIZE];
extern int finder_polls;
extern void (*finder_poll_hook)(void);
extern uint32_t now_us;
extern const model_t *model;
extern const model_t board_ry, board_v2, board_ml60;
extern int r_press[R_COLS][R_ROWS];
extern int v2_press[8][9];
extern const uint8_t v2_inputs[9];
extern int ml60_press[8][9];
extern const uint8_t ml60_inputs[9];

void reset_chip(const model_t *m);
// Press the key at a site (step, address, input) to pct % of its travel
void fake_press(uint16_t site, int pct);
