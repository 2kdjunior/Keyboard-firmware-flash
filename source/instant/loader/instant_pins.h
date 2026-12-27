/* The six wires the loader uses. GPL-3.0-or-later. The PC tests bring their own (INSTANT_PINS_TEST). */
#pragma once
#include <stdbool.h>
#include <stdint.h>

#if defined(INSTANT_PINS_TEST)
#include "test/pins_test.h"
#else
/*
 * Talker A, AT32F405RCT7-7 (hw/fw-map/processor-legs.csv):
 *   leg 38 PC7 RSWDIO   leg 39 PC8 RSWCLK1   leg 40 PC9 RSWCLK2   leg 57 PB5 RSWCLK3
 *   leg 37 PC6 RRST driver (330R in series, 2.2k to ground on the board)   leg 9 PC1 S_EN driver
 * RRST and S_EN are driven high or let go, never low. Clock lines rest low, RSWDIO rests let go with a pull-up.
 */
#include "at32f402_405.h"

#define PIN_DIO 7u
#define PIN_RRST 6u
#define PIN_S_EN 1u

static inline gpio_type *pins_clk_port(uint8_t r) { return r == 3 ? GPIOB : GPIOC; }
static inline uint32_t pins_clk_bit(uint8_t r) { return r == 1 ? 8u : r == 2 ? 9u : 5u; }
static inline void pins_mode(gpio_type *g, uint32_t pin, uint32_t mode, uint32_t pull) {
  g->omode &= ~(1u << pin);                                       /* push-pull */
  g->odrvr = (g->odrvr & ~(3u << (2 * pin))) | (2u << (2 * pin)); /* moderate drive: slower edges, less ringing */
  g->pull = (g->pull & ~(3u << (2 * pin))) | (pull << (2 * pin));
  g->cfgr = (g->cfgr & ~(3u << (2 * pin))) | (mode << (2 * pin));
}
static inline void pins_begin(void) {
  CRM->ahben1 |= (1u << 1) | (1u << 2); /* GPIOB, GPIOC */
  (void)CRM->ahben1;
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  for (uint8_t r = 1; r <= 3; r++) {
    pins_clk_port(r)->clr = 1u << pins_clk_bit(r);
    pins_mode(pins_clk_port(r), pins_clk_bit(r), 1, 0);
  }
  pins_mode(GPIOC, PIN_DIO, 0, 1);
}
static inline void pins_end(void) { pins_mode(GPIOC, PIN_DIO, 0, 1); } /* clocks stay driven low */
static inline void pins_dio_drive(void) { GPIOC->cfgr = (GPIOC->cfgr & ~(3u << (2 * PIN_DIO))) | (1u << (2 * PIN_DIO)); }
static inline void pins_dio_release(void) { GPIOC->cfgr &= ~(3u << (2 * PIN_DIO)); }
static inline void pins_dio_write(uint32_t bit) { GPIOC->scr = bit ? (1u << PIN_DIO) : (1u << (PIN_DIO + 16)); }
static inline uint32_t pins_dio_read(void) { return (GPIOC->idt >> PIN_DIO) & 1u; }
static inline void pins_clk(uint8_t r, uint32_t level) {
  if (level) pins_clk_port(r)->scr = 1u << pins_clk_bit(r);
  else pins_clk_port(r)->clr = 1u << pins_clk_bit(r);
}
static inline void pins_high_or_off(uint32_t pin, bool on) {
  GPIOC->scr = 1u << pin; /* only ever high */
  pins_mode(GPIOC, pin, on ? 1u : 0u, 0);
}
static inline void pins_reset_release(bool run) { pins_high_or_off(PIN_RRST, run); } /* false: 2.2k pulls RRST low */
static inline void pins_power(bool on) { pins_high_or_off(PIN_S_EN, on); }
static inline void pins_delay_ns(uint32_t ns) {
  const uint32_t t0 = DWT->CYCCNT, n = (ns * (system_core_clock / 1000000u)) / 1000u;
  while (DWT->CYCCNT - t0 < n)
    ;
}
#endif
