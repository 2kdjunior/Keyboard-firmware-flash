/*
 * WCH CH584 / CH585 start-up: the vector table, the reset code, the copy of
 * the RAM code (flash writing) and .data, .bss cleared.
 *
 * The image starts as the stock RongYuan program and WCH's own start-up
 * files do: the 4-byte jump the RongYuan boot runs at 0x5000
 * (`j _ch58x_reset`; the stock CK75SE image has `j 0x10EF8`), then the
 * vector table (the QingKe "absolute address" table, mtvec mode 3) from
 * 0x5004, whose entry 4 holds 0xF3F9BDA9 at image offset 0x14, the word
 * WCH's CH58x tables carry there. The Soul info block follows at offset
 * 0x1A0, the RongYuan chip label at offset 0x300 (ch58x_image.h).
 *
 * The reset code assumes nothing about who ran before (the chip's reset or
 * the RongYuan boot): interrupts off and every interrupt source in the PFIC
 * disabled, its own stack, global pointer and vector table.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "ch58x.h"
#include "ch58x_board.h"

extern uint32_t _data_lma[], _data_vma[], _edata[], _sbss[], _ebss[];
extern uint32_t _highcode_lma[], _highcode_vma[], _ehighcode[];

int main(void);
void ch58x_start(void);

__attribute__((interrupt, weak)) void SysTick_Handler(void) {}
__attribute__((interrupt, weak)) void USB_IRQHandler(void) {}
__attribute__((interrupt, weak)) void USB2_DEVICE_IRQHandler(void) {}

// Anything unexpected (a fault, a stray interrupt): stop, interrupts off.
// A plug-out and in restarts; nothing is written on the way.
__attribute__((interrupt, noreturn)) void ch58x_fault(void);
__attribute__((interrupt, noreturn)) void ch58x_fault(void) {
  // A fault or an interrupt nobody asked for: RongYuan's boot (the safety
  // net, rescue.c), from where the PC can write again
  __disable_irq();
  ch58x_to_boot();
}

// The image starts as WCH's own start-up files lay it out (and as the
// stock RongYuan program does): a 4-byte jump to the reset code at 0x5000,
// then the vector table from 0x5004 with WCH's word 0xF3F9BDA9 in entry 4
// (image offset 0x14). mtvec points at the table (0x5004, mode 3:
// a table of handler addresses).
__asm__(".section .vectors, \"ax\", @progbits\n"
        ".option push\n"
        ".option norvc\n"
        ".global _ch58x_vectors\n"
        "_ch58x_vectors:\n"
        "  j _ch58x_reset\n"
        ".global _ch58x_vector_base\n"
        "_ch58x_vector_base:\n"
        "  .word 0\n"                                // 0
        "  .word 0\n"                                // 1
        "  .word ch58x_fault\n"                      // 2 NMI
        "  .word ch58x_fault\n"                      // 3 hard fault
        "  .word 0xF3F9BDA9\n"                       // 4 (WCH's word)
        "  .rept 7\n  .word ch58x_fault\n  .endr\n"  // 5..11
        "  .word SysTick_Handler\n"                  // 12
        "  .rept 9\n  .word ch58x_fault\n  .endr\n"  // 13..21
        "  .word USB_IRQHandler\n"                   // 22 USB (full speed)
        "  .rept 14\n  .word ch58x_fault\n  .endr\n" // 23..36
        "  .word USB2_DEVICE_IRQHandler\n"           // 37 CH585 high speed
        "  .rept 2\n  .word ch58x_fault\n  .endr\n"  // 38..39
        ".option pop\n"
        ".text\n");

__asm__(".section .text.ch58x_reset, \"ax\", @progbits\n"
        ".global _ch58x_reset\n"
        ".align 2\n"
        "_ch58x_reset:\n"
        "  csrci mstatus, 8\n" // interrupts off (the boot may have left them on)
        "  .option push\n"
        "  .option norelax\n"
        "  la gp, __global_pointer$\n"
        "  .option pop\n"
        "  la t0, _ch58x_vector_base\n"
        "  ori t0, t0, 3\n"
        "  csrw mtvec, t0\n"
        "  la sp, _estack\n"
        "  j ch58x_start\n"
        ".text\n");

void ch58x_start(void) {
  // Every interrupt source off at the controller, pending ones dropped
  for (uint32_t i = 0; i < 2; i++) {
    PFIC->IRER[i] = 0xFFFFFFFFu;
    PFIC->IPRR[i] = 0xFFFFFFFFu;
  }
  // RAM code, .data from flash, .bss cleared (word loops: no library call
  // before the C run time is set up)
  uint32_t *src = _highcode_lma, *dst = _highcode_vma;
  while (dst < _ehighcode)
    *dst++ = *src++;
  src = _data_lma;
  dst = _data_vma;
  while (dst < _edata)
    *dst++ = *src++;
  for (dst = _sbss; dst < _ebss; dst++)
    *dst = 0;
  main();
  while (1)
    ;
}
