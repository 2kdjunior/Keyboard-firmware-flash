/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// Nations N32G43x vector table and reset handler for GCC. Soul's own, like
// the GD32F30x one (src/hardware/gd32f30x/startup.c): Nations' startup file
// and system_n32g43x.c are not used. 66 device vectors (n32g43x.h IRQn
// 0..65); only SysTick and the three USB ones have handlers here.

#include <stdint.h>

#include "n32g43x.h"

extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
extern int main(void);
extern void __libc_init_array(void);

void Reset_Handler(void);
void Default_Handler(void);
void n32g_reset_c(void);

// Unused vectors loop until the watchdog resets the chip (board.c keeps it
// running from the first instruction)
void Default_Handler(void) {
  while (1)
    ;
}

#define WEAK __attribute__((weak, alias("Default_Handler")))
void NMI_Handler(void) WEAK;
void HardFault_Handler(void) WEAK;
void MemManage_Handler(void) WEAK;
void BusFault_Handler(void) WEAK;
void UsageFault_Handler(void) WEAK;
void SVC_Handler(void) WEAK;
void DebugMon_Handler(void) WEAK;
void PendSV_Handler(void) WEAK;
void SysTick_Handler(void) WEAK;
void USB_HP_IRQHandler(void) WEAK;
void USB_LP_IRQHandler(void) WEAK;
void USBWakeUp_IRQHandler(void) WEAK;
void DMA_Channel1_IRQHandler(void) WEAK; // (builds with SA_CHAIN)

#define N32G43X_IRQS 66
#define IRQ(n) [16 + (n)]

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Woverride-init"
// Named like ST's start-up files: build.py and the emulator checks look for it
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + N32G43X_IRQS])(void) = {
    [0 ... 16 + N32G43X_IRQS - 1] = Default_Handler,
    [0] = (void (*)(void))(&_estack),
    [1] = Reset_Handler,
    [2] = NMI_Handler,
    [3] = HardFault_Handler,
    [4] = MemManage_Handler,
    [5] = BusFault_Handler,
    [6] = UsageFault_Handler,
    [7] = 0,
    [8] = 0,
    [9] = 0,
    [10] = 0,
    [11] = SVC_Handler,
    [12] = DebugMon_Handler,
    [13] = 0,
    [14] = PendSV_Handler,
    [15] = SysTick_Handler,
    IRQ(DMA_Channel1_IRQn) = DMA_Channel1_IRQHandler,
    IRQ(USB_HP_IRQn) = USB_HP_IRQHandler,
    IRQ(USB_LP_IRQn) = USB_LP_IRQHandler,
    IRQ(USBWakeUp_IRQn) = USBWakeUp_IRQHandler,
};
#pragma GCC diagnostic pop
_Static_assert(UCDR_IRQn < N32G43X_IRQS, "vector table too short");

/**
 * @brief Reset entry
 *
 * The maker's bootloader jumps here with its own stack, vector table and
 * maybe interrupts on, and (on MCHOSE's platform) a watchdog that cannot be
 * stopped. So the first store reloads the IWDG (key 0xAAAA; harmless when it
 * is not running), then interrupts off, our stack, our vector table and the
 * FPU before any C runs.
 */
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("ldr r0, =0x40003000\n" // IWDG->KEY
                 "movw r1, #0xAAAA\n"
                 "str r1, [r0]\n"
                 "cpsid i\n"
                 "ldr r0, =_estack\n"
                 "mov sp, r0\n"
                 // VTOR = our vector table
                 "ldr r0, =0xE000ED08\n"
                 "ldr r1, =g_pfnVectors\n"
                 "str r1, [r0]\n"
                 // CPACR: full access to CP10 and CP11 (the FPU)
                 "ldr r0, =0xE000ED88\n"
                 "ldr r1, [r0]\n"
                 "orr r1, r1, #(0xF << 20)\n"
                 "str r1, [r0]\n"
                 "dsb\n"
                 "isb\n"
                 "b n32g_reset_c\n");
}

__attribute__((noreturn, used)) void n32g_reset_c(void) {
  uint32_t *src = &_sidata;
  for (uint32_t *dst = &_sdata; dst < &_edata;)
    *dst++ = *src++;
  for (uint32_t *dst = &_sbss; dst < &_ebss;)
    *dst++ = 0;
  IWDG->KEY = 0xAAAA;
  __libc_init_array();
  main();
  while (1)
    ;
}
