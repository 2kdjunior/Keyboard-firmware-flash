/*
 * The scan that runs by itself (soul_chain_port.h) on the chips whose ADC does
 * a row of conversions by itself and has a DMA channel for them, started by
 * software: STM32F4, GD32F303, N32G43x (round 9). SysTick times the settle
 * (every Cortex-M has it, and nothing about a board's other timers need be
 * known), its interrupt starts the conversions, the DMA's puts the next
 * address out.
 *
 * Included once by the chip's soul_*_hw.c (after SA_PORT_OP, if it has its
 * own), which then defines:
 *
 *   SD_IRQ (before)     the DMA channel's interrupt
 *   void sd_load(const sa_visit_t *v, uint16_t *to)
 *                       the inputs of v next, DMA ready for their readings
 *   void sd_go(void)    convert them
 *   bool sd_in(void)    all in: takes the flag, no more DMA requests
 *   sa_port_setup, sa_port_off (calls sa_tick_off)
 *   SD_IRQ's handler    calls sa_chain_isr
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#define SA_PORT_SYSTICK 1
#include "soul_chain_port.h"

static void sd_load(const sa_visit_t *v, uint16_t *to);
static void sd_go(void);
static bool sd_in(void);

// The readings coming in, and the address before's
static uint16_t sd_buf[2][SA_CHAIN_INPUTS];
static uint8_t sd_fill;

static uint32_t sa_port_now(void) { return DWT->CYCCNT; }

static void sa_port_irq_hold(void) {
  sa_tick_go(false);
  NVIC_DisableIRQ(SD_IRQ);
  __DSB();
  __ISB();
}
static void sa_port_irq_go(void) {
  NVIC_EnableIRQ(SD_IRQ);
  sa_tick_go(true);
}

static void sa_port_convert(void) { sd_go(); }

static bool sa_port_in(void) {
  if (sa_tick_due()) { // (held: no interrupt does it)
    sa_tick_armed = false;
    sd_go();
  }
  return sd_in();
}

static void sa_port_take(uint16_t *to, uint32_t n, bool sent) {
  const uint16_t *const from = sd_buf[sent ? sd_fill ^ 1u : sd_fill];
  for (uint32_t i = 0; i < n; i++)
    to[i] = from[i] & 0xFFFu;
}

static void sa_port_send(const sa_visit_t *v, uint16_t *to, uint32_t settle,
                         uint32_t at) {
  (void)to;
  sd_fill ^= 1u;
  sd_load(v, sd_buf[sd_fill]);
  sa_tick_arm(settle, at);
}

// Erasing flash stops the core for up to two seconds, and the scan with it.
// That time does not count (it did not with a SysTick a millisecond either):
// else the scan would look as if it had stopped by itself
void sa_port_stood_still(uint32_t cycles) {
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_ms_at += cycles;
  __set_PRIMASK(primask);
}
