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

// Nuvoton M480 vector table and reset handler for GCC. Soul's own, like the
// GD32F4 one (src/hardware/gd32f4xx/startup.c): M480BSP's startup_M480.S
// pulls in newlib's _start and its HardFault helpers, which Soul does not
// need. Only the vectors this firmware uses have handlers (SysTick and the
// high-speed USB device, IRQ 65 "USBD20" in M480.h); the M480 has 109
// device vectors (IRQ 0..108).

#include <stdint.h>

extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
extern int main(void);
extern void __libc_init_array(void);

void Reset_Handler(void);
void Default_Handler(void);
void m480_reset_c(void);

// Unused vectors stop here (nothing in this firmware enables them)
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
void USBD20_IRQHandler(void) WEAK;
void EADC00_IRQHandler(void) WEAK; // (builds with SA_CHAIN)

#define M480_NUM_DEVICE_VECTORS 109

// Named like ST's start-up files: build.py and the emulator checks look for it
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[16 + M480_NUM_DEVICE_VECTORS])(void) = {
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
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 10
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 20
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 30
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 40
    Default_Handler,
    Default_Handler,
    EADC00_IRQHandler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 50
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 60
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    USBD20_IRQHandler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 70
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 80
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 90
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    Default_Handler,
    // IRQ 100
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
 * A loader (the LDROM, a debug probe) may start us with interrupts enabled
 * and its own stack and vector table. Mask interrupts until board_init has
 * set things up, take our own stack, point VTOR at our table and switch the
 * FPU on before any C runs.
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
                 "b m480_reset_c\n");
}

__attribute__((noreturn, used)) void m480_reset_c(void) {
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
