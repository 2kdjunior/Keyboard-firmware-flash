/*
 * GD32F303 vector table for the movable Soul (src/soul_any_start.c has
 * the rest). The position of each interrupt is GigaDevice's (the same as ST's F1).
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
void USBD_LP_CAN0_RX0_IRQHandler(void);
void USBD_HP_CAN0_TX_IRQHandler(void);
void USBD_WKUP_IRQHandler(void);
void DMA0_Channel0_IRQHandler(void); // (soul_any_gd32f303_hw.c, builds with SA_CHAIN)

#define GD_IRQS 60

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Woverride-init"
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + GD_IRQS])(void) = {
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
    [16 ... 16 + GD_IRQS - 1] = Default_Handler,
#if defined(SA_CHAIN)
    [16 + DMA0_Channel0_IRQn] = DMA0_Channel0_IRQHandler,
#endif
    [16 + USBD_HP_CAN0_TX_IRQn] = USBD_HP_CAN0_TX_IRQHandler,
    [16 + USBD_LP_CAN0_RX0_IRQn] = USBD_LP_CAN0_RX0_IRQHandler,
    [16 + USBD_WKUP_IRQn] = USBD_WKUP_IRQHandler,
};
#pragma GCC diagnostic pop
