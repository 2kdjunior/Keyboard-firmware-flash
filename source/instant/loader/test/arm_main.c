/* Wraps the real talker code for Unicorn (arm_test.py). GPL-3.0-or-later. */
#include "../instant_loader.h"
unsigned int system_core_clock = 216000000u;
volatile uint32_t arm_hooks, arm_result, arm_mask = 7;
void instant_loader_idle_hook(void) { arm_hooks++; }
void arm_entry(void) {
  arm_result = 0x100u | instant_loader_run((uint8_t)arm_mask);
  for (;;) __asm volatile("bkpt 0");
}
