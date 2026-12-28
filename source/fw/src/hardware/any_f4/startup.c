/*
 * STM32F4-class vector table for the movable Soul (src/soul_any_start.c has
 * the rest). The position of each interrupt is ST's.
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
void OTG_FS_IRQHandler(void);
void OTG_HS_IRQHandler(void);
void DMA2_Stream0_IRQHandler(void); // (soul_any_f4_hw.c, builds with SA_CHAIN)

#define F4_IRQS 86

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Woverride-init"
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + F4_IRQS])(void) = {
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
    [16 ... 16 + F4_IRQS - 1] = Default_Handler,
    [16 + OTG_FS_IRQn] = OTG_FS_IRQHandler,
#if defined(SA_CHAIN)
    [16 + DMA2_Stream0_IRQn] = DMA2_Stream0_IRQHandler,
#endif
#if defined(USB_OTG_HS_PERIPH_BASE)
    [16 + OTG_HS_IRQn] = OTG_HS_IRQHandler,
#endif
};
#pragma GCC diagnostic pop
