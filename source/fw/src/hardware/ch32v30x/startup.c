/*
 * WCH CH32V30x start-up: the vector table, the reset code and the RAM check.
 *
 * The image starts with its vector table (the QingKe V4 "absolute address"
 * table, mtvec mode 3). Entry 0 is the instruction a reset or a maker's
 * bootloader jumps to: `j _ch32_reset`, as WCH's own images and the XSYD
 * image (j 0x49E6 at offset 0) begin. The table is followed by the Soul image
 * info block (include/../hardware/ch32v30x/ch32v_image.h) at offset 0x1A0.
 *
 * The reset code assumes nothing about who ran before (the chip's reset, the
 * WCH ISP loader or a maker's bootloader): interrupts off, its own stack,
 * global pointer and vector table, .data copied, .bss cleared.
 *
 * RAM check: the CH32V303 / V305 / V307 share 320 KB of SRAM between code
 * and data, split by the option bytes (USER bits 7:5, SRAM_CODE_MODE). Soul
 * never changes option bytes, so it runs with whatever split the maker's
 * firmware left. If that split gives less RAM than this build links for, the
 * reset code stops before it touches RAM (a tight loop, interrupts off, no
 * flash written) instead of running with its stack in missing memory. The
 * PC side checks the same thing before it installs (docs/CH32V.md).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "ch32v30x.h"
#include "ch32v_board.h"
#include "ch32v_image.h"

extern uint32_t _data_lma[], _data_vma[], _edata[], _sbss[], _ebss[];
extern uint32_t _ch32_ram_kb[]; // linker: RAM this build needs, in KB

int main(void);
void ch32_start(void);
void ch32_ram_too_small(void);

__attribute__((interrupt, weak)) void SysTick_Handler(void) {}
__attribute__((interrupt, weak)) void DMA1_Channel1_IRQHandler(void) {}
__attribute__((interrupt, weak)) void USBFS_IRQHandler(void) {}
__attribute__((interrupt, weak)) void USBHS_IRQHandler(void) {}

// Anything unexpected (a fault, a stray interrupt): stop, interrupts off.
// A plug-out and in restarts; nothing is written on the way.
__attribute__((interrupt, noreturn)) void ch32_fault(void);
__attribute__((interrupt, noreturn)) void ch32_fault(void) {
  __disable_irq();
  while (1)
    ;
}

// RAM (KB) for each SRAM_CODE_MODE (USER bits 7:5) of the CH32V303 /
// V305 / V307 "large RAM" parts: 00x 128 KB, 01x 96 KB, 10x 64 KB, 11x
// 32 KB. WCH's SDK header (FLASH_OBR_RAM_CODE_MOD) and wchisp know only
// bits 7:6; some newer notes read 110 as 192 KB. Where the two readings
// differ (110) the smaller one is taken: at worst a chip that really has
// more RAM is refused, never one with less run.
const uint8_t ch32_ram_kb_by_mode[8] = {128, 128, 96, 96, 64, 64, 32, 32};

// The vector table. QingKe V4 sends interrupt n (and its faults) through
// entry n; entry 0 is never an interrupt, so it holds the jump to the reset
// code. 4-byte instructions (norvc) so every entry is one word.
#define CH32_V3(x) ".word " #x "\n.word " #x "\n.word " #x "\n"
__asm__(".section .vectors, \"ax\", @progbits\n"
        ".option push\n"
        ".option norvc\n"
        ".global _ch32_vectors\n"
        "_ch32_vectors:\n"
        "  j _ch32_reset\n"                        // 0
        "  .word 0\n"                              // 1
        "  .word ch32_fault\n"                     // 2 NMI
        "  .word ch32_fault\n"                     // 3 hard fault
        "  .rept 8\n  .word ch32_fault\n  .endr\n" // 4..11
        "  .word SysTick_Handler\n"                // 12
        "  .rept 14\n  .word ch32_fault\n  .endr\n" // 13..26
        "  .word DMA1_Channel1_IRQHandler\n"        // 27
        "  .rept 55\n  .word ch32_fault\n  .endr\n" // 28..82
        "  .word USBFS_IRQHandler\n"               // 83
        "  .word ch32_fault\n"                     // 84 USBHS wake-up
        "  .word USBHS_IRQHandler\n"               // 85
        "  .rept 18\n  .word ch32_fault\n  .endr\n" // 86..103
        ".option pop\n"
        ".text\n");

// Reset: no RAM is touched until the RAM check passed
__asm__(".section .text.ch32_reset, \"ax\", @progbits\n"
        ".global _ch32_reset\n"
        ".align 2\n"
        "_ch32_reset:\n"
        "  csrci mstatus, 8\n" // interrupts off (a bootloader may have left them on)
        "  .option push\n"
        "  .option norelax\n"
        "  la gp, __global_pointer$\n"
        "  .option pop\n"
        "  la t0, _ch32_vectors\n"
        "  ori t0, t0, 3\n"
        "  csrw mtvec, t0\n"
        // RAM check (large-RAM parts only: chip ID 0x303 / 0x305 / 0x307)
        "  li t0, 0x1FFFF704\n"
        "  lw t1, 0(t0)\n"
        "  srli t1, t1, 20\n"
        "  li t2, 0x303\n"
        "  beq t1, t2, 1f\n"
        "  li t2, 0x305\n"
        "  beq t1, t2, 1f\n"
        "  li t2, 0x307\n"
        "  bne t1, t2, 2f\n"
        "1:\n"
        "  li t0, 0x1FFFF802\n" // option byte USER
        "  lbu t1, 0(t0)\n"
        "  srli t1, t1, 5\n"
        "  andi t1, t1, 7\n"
        "  la t2, ch32_ram_kb_by_mode\n"
        "  add t2, t2, t1\n"
        "  lbu t1, 0(t2)\n"
        "  la t2, _ch32_ram_kb\n"
        "  bltu t1, t2, ch32_ram_too_small\n"
        "2:\n"
        "  la sp, _estack\n"
        "  j ch32_start\n"
        ".global ch32_ram_too_small\n"
        "ch32_ram_too_small:\n"
        "  j ch32_ram_too_small\n"
        ".text\n");

void ch32_start(void) {
  // .data from flash, .bss cleared (word loops: no library call before
  // the C run time is set up)
  uint32_t *src = _data_lma, *dst = _data_vma;
  while (dst < _edata)
    *dst++ = *src++;
  for (dst = _sbss; dst < _ebss; dst++)
    *dst = 0;
  main();
  while (1)
    ;
}

uint32_t ch32_family(void) {
  const uint32_t f = *(const volatile uint32_t *)CH32_CHIP_ID >> 20;
  return (f == 0x303 || f == 0x305 || f == 0x307) ? f : 0;
}

// WCH's start-up values for the QingKe V4F: pipelining and branch prediction
// on (corecfgr 0xBC0 = 0x1F); interrupt nesting and hardware stacking off
// (intsyscr 0x804 = 0): Soul's handlers are plain RISC-V interrupt
// functions that save their own registers. Only on the chips these CSRs are
// documented for.
__attribute__((noinline)) void ch32_core_setup(void) {
  if (!ch32_family())
    return;
  __asm volatile("csrw 0xbc0, %0" ::"r"(0x1Fu));
  __asm volatile("csrw 0x804, %0" ::"r"(0u));
}
