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

// GD32F4xx vector table and reset handler for GCC. GigaDevice ships start-up
// files for Keil and IAR only; the vector order here is that of its
// startup_gd32f405_425.s (GD32F4xx firmware library V2.1.0), extended to the
// 91 device vectors of the GD32F427 (openwoot reads 16 + 91 on the Wooting
// 80HE's chip), the extra ones unused.

#include <stdint.h>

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
void WWDGT_IRQHandler(void) WEAK;
void LVD_IRQHandler(void) WEAK;
void TAMPER_STAMP_IRQHandler(void) WEAK;
void RTC_WKUP_IRQHandler(void) WEAK;
void FMC_IRQHandler(void) WEAK;
void RCU_CTC_IRQHandler(void) WEAK;
void EXTI0_IRQHandler(void) WEAK;
void EXTI1_IRQHandler(void) WEAK;
void EXTI2_IRQHandler(void) WEAK;
void EXTI3_IRQHandler(void) WEAK;
void EXTI4_IRQHandler(void) WEAK;
void DMA0_Channel0_IRQHandler(void) WEAK;
void DMA0_Channel1_IRQHandler(void) WEAK;
void DMA0_Channel2_IRQHandler(void) WEAK;
void DMA0_Channel3_IRQHandler(void) WEAK;
void DMA0_Channel4_IRQHandler(void) WEAK;
void DMA0_Channel5_IRQHandler(void) WEAK;
void DMA0_Channel6_IRQHandler(void) WEAK;
void ADC_IRQHandler(void) WEAK;
void CAN0_TX_IRQHandler(void) WEAK;
void CAN0_RX0_IRQHandler(void) WEAK;
void CAN0_RX1_IRQHandler(void) WEAK;
void CAN0_EWMC_IRQHandler(void) WEAK;
void EXTI5_9_IRQHandler(void) WEAK;
void TIMER0_BRK_TIMER8_IRQHandler(void) WEAK;
void TIMER0_UP_TIMER9_IRQHandler(void) WEAK;
void TIMER0_TRG_CMT_TIMER10_IRQHandler(void) WEAK;
void TIMER0_Channel_IRQHandler(void) WEAK;
void TIMER1_IRQHandler(void) WEAK;
void TIMER2_IRQHandler(void) WEAK;
void TIMER3_IRQHandler(void) WEAK;
void I2C0_EV_IRQHandler(void) WEAK;
void I2C0_ER_IRQHandler(void) WEAK;
void I2C1_EV_IRQHandler(void) WEAK;
void I2C1_ER_IRQHandler(void) WEAK;
void SPI0_IRQHandler(void) WEAK;
void SPI1_IRQHandler(void) WEAK;
void USART0_IRQHandler(void) WEAK;
void USART1_IRQHandler(void) WEAK;
void USART2_IRQHandler(void) WEAK;
void EXTI10_15_IRQHandler(void) WEAK;
void RTC_Alarm_IRQHandler(void) WEAK;
void USBFS_WKUP_IRQHandler(void) WEAK;
void TIMER7_BRK_TIMER11_IRQHandler(void) WEAK;
void TIMER7_UP_TIMER12_IRQHandler(void) WEAK;
void TIMER7_TRG_CMT_TIMER13_IRQHandler(void) WEAK;
void TIMER7_Channel_IRQHandler(void) WEAK;
void DMA0_Channel7_IRQHandler(void) WEAK;
void SDIO_IRQHandler(void) WEAK;
void TIMER4_IRQHandler(void) WEAK;
void SPI2_IRQHandler(void) WEAK;
void UART3_IRQHandler(void) WEAK;
void UART4_IRQHandler(void) WEAK;
void TIMER5_DAC_IRQHandler(void) WEAK;
void TIMER6_IRQHandler(void) WEAK;
void DMA1_Channel0_IRQHandler(void) WEAK;
void DMA1_Channel1_IRQHandler(void) WEAK;
void DMA1_Channel2_IRQHandler(void) WEAK;
void DMA1_Channel3_IRQHandler(void) WEAK;
void DMA1_Channel4_IRQHandler(void) WEAK;
void CAN1_TX_IRQHandler(void) WEAK;
void CAN1_RX0_IRQHandler(void) WEAK;
void CAN1_RX1_IRQHandler(void) WEAK;
void CAN1_EWMC_IRQHandler(void) WEAK;
void USBFS_IRQHandler(void) WEAK;
void DMA1_Channel5_IRQHandler(void) WEAK;
void DMA1_Channel6_IRQHandler(void) WEAK;
void DMA1_Channel7_IRQHandler(void) WEAK;
void USART5_IRQHandler(void) WEAK;
void I2C2_EV_IRQHandler(void) WEAK;
void I2C2_ER_IRQHandler(void) WEAK;
void USBHS_EP1_Out_IRQHandler(void) WEAK;
void USBHS_EP1_In_IRQHandler(void) WEAK;
void USBHS_WKUP_IRQHandler(void) WEAK;
void USBHS_IRQHandler(void) WEAK;
void DCI_IRQHandler(void) WEAK;
void TRNG_IRQHandler(void) WEAK;
void FPU_IRQHandler(void) WEAK;

#define GD32_NUM_DEVICE_VECTORS 91

// Named like ST's start-up files: build.py and the emulator checks look for it
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + GD32_NUM_DEVICE_VECTORS])(void) = {
    (void (*)(void))(uintptr_t)&_estack,
    Reset_Handler,
    NMI_Handler,
    HardFault_Handler,
    MemManage_Handler,
    BusFault_Handler,
    UsageFault_Handler,
    0,
    0,
    0,
    0,
    SVC_Handler,
    DebugMon_Handler,
    0,
    PendSV_Handler,
    SysTick_Handler,
    // IRQ 0
    WWDGT_IRQHandler,
    LVD_IRQHandler,
    TAMPER_STAMP_IRQHandler,
    RTC_WKUP_IRQHandler,
    FMC_IRQHandler,
    RCU_CTC_IRQHandler,
    EXTI0_IRQHandler,
    EXTI1_IRQHandler,
    EXTI2_IRQHandler,
    EXTI3_IRQHandler,
    // IRQ 10
    EXTI4_IRQHandler,
    DMA0_Channel0_IRQHandler,
    DMA0_Channel1_IRQHandler,
    DMA0_Channel2_IRQHandler,
    DMA0_Channel3_IRQHandler,
    DMA0_Channel4_IRQHandler,
    DMA0_Channel5_IRQHandler,
    DMA0_Channel6_IRQHandler,
    ADC_IRQHandler,
    CAN0_TX_IRQHandler,
    // IRQ 20
    CAN0_RX0_IRQHandler,
    CAN0_RX1_IRQHandler,
    CAN0_EWMC_IRQHandler,
    EXTI5_9_IRQHandler,
    TIMER0_BRK_TIMER8_IRQHandler,
    TIMER0_UP_TIMER9_IRQHandler,
    TIMER0_TRG_CMT_TIMER10_IRQHandler,
    TIMER0_Channel_IRQHandler,
    TIMER1_IRQHandler,
    TIMER2_IRQHandler,
    // IRQ 30
    TIMER3_IRQHandler,
    I2C0_EV_IRQHandler,
    I2C0_ER_IRQHandler,
    I2C1_EV_IRQHandler,
    I2C1_ER_IRQHandler,
    SPI0_IRQHandler,
    SPI1_IRQHandler,
    USART0_IRQHandler,
    USART1_IRQHandler,
    USART2_IRQHandler,
    // IRQ 40
    EXTI10_15_IRQHandler,
    RTC_Alarm_IRQHandler,
    USBFS_WKUP_IRQHandler,
    TIMER7_BRK_TIMER11_IRQHandler,
    TIMER7_UP_TIMER12_IRQHandler,
    TIMER7_TRG_CMT_TIMER13_IRQHandler,
    TIMER7_Channel_IRQHandler,
    DMA0_Channel7_IRQHandler,
    Default_Handler, // 48 EXMC, not on the F425
    SDIO_IRQHandler,
    // IRQ 50
    TIMER4_IRQHandler,
    SPI2_IRQHandler,
    UART3_IRQHandler,
    UART4_IRQHandler,
    TIMER5_DAC_IRQHandler,
    TIMER6_IRQHandler,
    DMA1_Channel0_IRQHandler,
    DMA1_Channel1_IRQHandler,
    DMA1_Channel2_IRQHandler,
    DMA1_Channel3_IRQHandler,
    // IRQ 60
    DMA1_Channel4_IRQHandler,
    Default_Handler, // 61 ENET, not on the F425
    Default_Handler, // 62 ENET wake-up
    CAN1_TX_IRQHandler,
    CAN1_RX0_IRQHandler,
    CAN1_RX1_IRQHandler,
    CAN1_EWMC_IRQHandler,
    USBFS_IRQHandler,
    DMA1_Channel5_IRQHandler,
    DMA1_Channel6_IRQHandler,
    // IRQ 70
    DMA1_Channel7_IRQHandler,
    USART5_IRQHandler,
    I2C2_EV_IRQHandler,
    I2C2_ER_IRQHandler,
    USBHS_EP1_Out_IRQHandler,
    USBHS_EP1_In_IRQHandler,
    USBHS_WKUP_IRQHandler,
    USBHS_IRQHandler,
    DCI_IRQHandler,
    Default_Handler, // 79 reserved
    // IRQ 80
    TRNG_IRQHandler,
    FPU_IRQHandler,
    // IRQ 82-90: GD32F427/F470 peripherals this firmware never enables
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
};

/**
 * @brief Reset entry
 *
 * The Wooting bootloader (or any loader) may jump here with interrupts
 * enabled, its own stack and its own vector table, and maybe with BASEPRI
 * or FAULTMASK set or running on the process stack. Mask interrupts until
 * board_init has switched every interrupt source off, clear BASEPRI and
 * FAULTMASK (a priority mask left set would keep the USB and scan
 * interrupts from ever running), go back to the main stack in privileged
 * mode (CONTROL = 0) and take our own stack, point VTOR at our table and
 * switch the FPU on before any C runs.
 */
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("cpsid i\n"
                 "movs r0, #0\n"
                 "msr basepri, r0\n"
                 "cpsie f\n"
                 "msr control, r0\n"
                 "isb\n"
                 "ldr r0, =_estack\n"
                 "msr msp, r0\n"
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
