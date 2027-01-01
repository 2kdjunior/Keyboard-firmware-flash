/*
 * sa_live_test.c / sa_delay_test.c for a keyboard that is no Soul AT32 (the
 * MAD68 HE Limited, the MadLions V1 boards, Keychron's): the stand-ins and
 * the start-up sa_holds_test.c has for those, without their wiring blocks.
 * The build has the keyboard's own config.h (fw/tests/boards/flags.py).
 * A universal build on another chip (soul-ch32v, soul-hpm ..) gets a 64-key board
 * with eight addresses and eight inputs, or CHAIN_ADDRESSES of them.
 */
#include "common.h"
#include "distance.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "matrix.h"
#include "soul.h"
#include "soul_events.h"
#include "soul_live.h"
#include "wear_leveling.h"

#include <stdio.h>
#include <stdlib.h>

#if defined(SOUL_AT32_UNIVERSAL)
#include "soul_at32.h"
#if !defined(CHAIN_ADDRESSES)
#define CHAIN_ADDRESSES 8
#endif
#define NKEYS 64
#undef ADC_NUM_MUX_INPUTS
#define ADC_NUM_MUX_INPUTS ((NKEYS + CHAIN_ADDRESSES - 1) / CHAIN_ADDRESSES)
#undef ADC_OVERSAMPLE
#define ADC_OVERSAMPLE 1
#else
#define NKEYS LIVE_BOARD_KEYS
#endif
static uint32_t now_us;
static int failures;

uint8_t wl_cache[WL_VIRTUAL_SIZE] __attribute__((aligned(8)));
bool wear_leveling_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr > WL_VIRTUAL_SIZE || len > WL_VIRTUAL_SIZE - addr)
    return false;
  memcpy(&wl_cache[addr], buf, len);
  return true;
}
bool wear_leveling_begin(uint32_t len) { return (void)len, true; }
bool wear_leveling_commit(void) { return true; }
bool migration_try_migrate(void) { return false; }
uint32_t timer_read(void) { return now_us / 1000; }
uint32_t board_cycle_count(void) { return now_us * (uint32_t)(F_CPU / 1000000); }
void board_enter_bootloader(void) {}
void advanced_key_clear(void) {}
void hid_keycode_add(uint8_t keycode) { (void)keycode; }
void hid_keycode_remove(uint8_t keycode) { (void)keycode; }
void hid_send_reports(void) {}
void layout_release_all(void) {}
void layout_load_advanced_keys(void) {}
uint8_t layout_current_layer(void) { return 0; }
uint8_t layout_key_output(uint8_t key) { return (void)key, 0; }
uint8_t layout_advanced_key_type(uint8_t layer, uint8_t key) {
  return (void)layer, (void)key, 0;
}
uint8_t layout_active_keycode(uint8_t key) { return (void)key, 0; }
uint8_t layout_current_keycode(uint8_t key) { return (void)key, 0; }
bool layout_keycode_held(uint8_t keycode) { return (void)keycode, false; }
bool layout_select_profile(uint8_t profile) { return (void)profile, true; }

#if defined(SOUL_AT32_VENDOR)
bool soul_nuphy_armed(void) { return false; }
bool soul_vendor_command(const uint8_t *in, uint8_t *out, bool *handled) {
  return (void)in, (void)out, *handled = false;
}
#endif

#if defined(SOUL_BOARD_BLOCK)
#include "soul_board.h"
const soul_board_t soul_board = {.num_keys = NUM_KEYS,
                                 .bootmagic_key = SOUL_BOARD_NONE};
bool soul_board_ok(void) { return false; }
#endif

#if defined(SOUL_AT32_UNIVERSAL)
const sa_block_t *sa_block(void) { return NULL; }
const sa_block_t *sa_block_written(void) { return NULL; }
uint8_t sa_key(uint8_t which) { return which; }
bool sa_command(const uint8_t *in, uint8_t *out, bool *handled) {
  return (void)in, (void)out, *handled = false;
}
uint16_t analog_rest_hint(uint8_t key) { return (void)key, 0; }
#if defined(SA_RAM_SHARED)
void *sa_scratch(void) {
  static eeconfig_profile_t scratch;
  return &scratch;
}
#endif
#endif

// The rest of the driver (the readings are sa_live_test.c's)
void analog_init(void) {}
uint32_t analog_num_keys(void) { return NKEYS; }
bool analog_stalled(void) { return false; }
uint32_t analog_fault_count(void) { return 0; }
uint32_t analog_frame_cycles(void) { return 0; }
void analog_scan_state(uint8_t *out) { memset(out, 0, 8); }
#if !defined(ANALOG_HAS_LIVE)
// (a build without live readings: nobody asks for them)
typedef struct {
  uint32_t cycles;
  uint8_t n, key[3];
  uint16_t raw16[3];
} analog_live_t;
#endif

static eeconfig_t *ee(void) { return (eeconfig_t *)wl_cache; }
static soul_settings_t *ss(void) {
  return (soul_settings_t *)&wl_cache[SOUL_SETTINGS_OFFSET];
}

typedef struct {
  const char *name;
  uint8_t actuation, rt_down, rt_up;
  bool continuous;
  uint8_t flags; // SOUL_KEY_*
  uint8_t it_speed, it_point, top_dz;
  bool lowest; // Lowest point mode in the profile
} settings_t;

static void apply(const settings_t *s) {
  for (int p = 0; p < NUM_PROFILES; p++) {
    for (int k = 0; k < NUM_KEYS; k++) {
      actuation_t *a = &ee()->profiles[p].actuation_map[k];
      a->actuation_point = s->actuation;
      a->rt_down = s->rt_down;
      a->rt_up = s->rt_up;
      a->continuous = s->continuous;
      soul_key_t *sk = &ss()->keys[p][k];
      sk->flags = s->flags;
      sk->it_speed = s->it_speed;
      sk->it_point = s->it_point;
      sk->top_dz = s->top_dz;
      sk->bottom_dz = 0;
      sk->it_lift = s->rt_up ? s->rt_up : 8;
    }
    ss()->lowest[p] = s->lowest ? 1 : 0;
  }
}

static void boot(const settings_t *s, uint8_t settle10) {
  (void)settle10;
  now_us = 1000000;
  memset(wl_cache, 0xFF, sizeof(wl_cache));
  eeconfig_init();
  soul_init();
  const eeconfig_calibration_t cal = {4095, 700};
  memcpy(&ee()->calibration, &cal, sizeof(cal));
  apply(s);
  soul_init();
  matrix_init();
}

// Some keys of the board by name (sa_delay_test.c, sa_brush_test.c): any will do
#define K_Q 16
#define K_W 17
#define K_E 18
#define K_A 31
#define K_S 32
#define K_D 33
#define K_F 34
