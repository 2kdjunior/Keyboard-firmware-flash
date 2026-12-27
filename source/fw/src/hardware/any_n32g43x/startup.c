/*
 * N32G43x vector table for the movable Soul (src/soul_any_start.c has
 * the rest). The position of each interrupt is Nations'.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "any_chip.h"

extern uint32_t _estack[];
void Reset_Handler(void);
void Default_Handler(void);
void NMI_Handler(void);
void HardFault_Handler(void);
void MemManage_Handler(void);
void BusFault_Handler(void);
void UsageFault_Handler(void);
void SysTick_Handler(void);
void USB_LP_IRQHandler(void);
void USB_HP_IRQHandler(void);
void USBWakeUp_IRQHandler(void);
void DMA_Channel1_IRQHandler(void); // (soul_any_n32g43x_hw.c, builds with SA_CHAIN)

#define N32_IRQS 66

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Woverride-init"
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + N32_IRQS])(void) = {
    (void (*)(void))(uintptr_t)_estack,
    Reset_Handler,
    NMI_Handler,
    HardFault_Handler,
    MemManage_Handler,
    BusFault_Handler,
    UsageFault_Handler,
    [7 ... 10] = 0,
    [11] = Default_Handler,
    [12] = Default_Handler,
    [13] = 0,
    [14] = Default_Handler,
    [15] = SysTick_Handler,
    [16 ... 16 + N32_IRQS - 1] = Default_Handler,
#if defined(SA_CHAIN)
    [16 + DMA_Channel1_IRQn] = DMA_Channel1_IRQHandler,
#endif
    [16 + USB_HP_IRQn] = USB_HP_IRQHandler,
    [16 + USB_LP_IRQn] = USB_LP_IRQHandler,
    [16 + USBWakeUp_IRQn] = USBWakeUp_IRQHandler,
};
#pragma GCC diagnostic pop
