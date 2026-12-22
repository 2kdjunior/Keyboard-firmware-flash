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

// GD32F30x vector table and reset handler for GCC. GigaDevice ships start-up
// files for Keil and IAR only. The table has the 16 core vectors and the 60
// device vectors of the GD32F30x XD line (IRQn 0-59 in gd32f30x.h); the
// handlers this firmware uses are placed by their IRQn number, every other
// one is Default_Handler.

#include <stdint.h>

#include "gd32f30x.h"

extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
extern int main(void);
extern void __libc_init_array(void);

void Reset_Handler(void);
void Default_Handler(void);
void gd32_reset_c(void);

// Unused vectors loop until the free watchdog resets the chip (board.c arms
// it early in board_init)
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
void DMA0_Channel0_IRQHandler(void) WEAK;
void USBD_HP_CAN0_TX_IRQHandler(void) WEAK;
void USBD_LP_CAN0_RX0_IRQHandler(void) WEAK;
void USBD_WKUP_IRQHandler(void) WEAK;
void TIMER6_IRQHandler(void) WEAK;

#define GD32F30X_IRQS 60
#define IRQ(n) [16 + (n)]

// Every entry starts as Default_Handler and the used ones are set after it
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Woverride-init"
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + GD32F30X_IRQS])(void) = {
    [0 ... 16 + GD32F30X_IRQS - 1] = Default_Handler,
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
    IRQ(DMA0_Channel0_IRQn) = DMA0_Channel0_IRQHandler,
    IRQ(USBD_HP_CAN0_TX_IRQn) = USBD_HP_CAN0_TX_IRQHandler,
    IRQ(USBD_LP_CAN0_RX0_IRQn) = USBD_LP_CAN0_RX0_IRQHandler,
    IRQ(USBD_WKUP_IRQn) = USBD_WKUP_IRQHandler,
    IRQ(TIMER6_IRQn) = TIMER6_IRQHandler,
};
#pragma GCC diagnostic pop
_Static_assert(TIMER6_IRQn < GD32F30X_IRQS && USBD_WKUP_IRQn < GD32F30X_IRQS,
               "vector table too short");

/**
 * @brief Reset entry
 *
 * The Wooting bootloader (or any loader) may jump here with interrupts
 * enabled, its own stack and its own vector table. Mask interrupts until
 * board_init has switched every interrupt source off, take our own stack,
 * point VTOR at our table and switch the FPU on before any C runs.
 */
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("cpsid i\n"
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
                 "b gd32_reset_c\n");
}

__attribute__((noreturn, used)) void gd32_reset_c(void) {
  uint32_t *src = &_sidata;
  for (uint32_t *dst = &_sdata; dst < &_edata;)
    *dst++ = *src++;
  for (uint32_t *dst = &_sbss; dst < &_ebss;)
    *dst++ = 0;
  __libc_init_array();
  main();
  while (1)
    ;
}
