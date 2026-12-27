// What sa_learn_test.c stands in for: common.h, hardware/hardware.h, matrix.h, soul.h
// and wear_leveling.h, as far as src/soul_at32.c uses them
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define SOUL_AT32_UNIVERSAL 1
#define SA_CHAIN 1
#define MATRIX_LIVE 1
#define SA_EARLY_LIVE 1
#define ANALOG_HAS_COLUMN_HOOK 1
#define ANALOG_MAX_COLUMNS 16
#define ANALOG_LIVE_KEYS 6
#define SA_PLAY_SETTLE_US 20
#define SA_MADLIGHT_SETTLE_US 16
#define AT32F405RCT7
#define F_CPU 216000000L
#define SOUL_SETTINGS_OFFSET 0
#define M_MAX(a, b) ((a) > (b) ? (a) : (b))
#define M_MIN(a, b) ((a) < (b) ? (a) : (b))

typedef struct {
  uint8_t scan_settle, learn_off, learn_settle, learn_info, live_off;
} soul_settings_t;
extern soul_settings_t settings;
#define soul_settings (&settings)
bool wear_leveling_write(uint32_t addr, const void *buf, uint32_t len);

typedef struct {
  uint32_t cycles;
  uint8_t n;
  uint8_t key[3];
  uint16_t raw16[3];
} analog_live_t;

uint32_t timer_read(void);
static inline uint32_t timer_elapsed(uint32_t last) { return timer_read() - last; }
uint32_t board_cycle_count(void);
void matrix_column_hook(void);
bool matrix_still(void);
