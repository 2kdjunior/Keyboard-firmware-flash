/*
 * HPM5300 start-up: what the chip's ROM reads before it runs anything (the
 * XPI NOR option block and the boot header), the entry point, RAM set-up
 * and the trap handler.
 *
 * The block and header layouts are HPMicro's (hpm_sdk: boards/hpm5300evk/
 * board.c and soc/HPM5300/HPM5361/boot/hpm_bootheader.[ch], BSD-3). The ROM
 * runs the image in place (load address = its flash address), unsigned and
 * not encrypted: header flags 0, no hash, no signature block.
 *
 * The trap handler runs in direct (non-vectored) mode: every interrupt
 * comes here, external ones are claimed from the PLIC and handed on.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include <stdint.h>
#include <string.h>

#include "config.h" // SA_CHAIN
#include "hpm_bootheader.h"
#include "hpm_common.h"
#include "hpm_soc.h"
#include "hpm_plic_drv.h"

//--------------------------------------------------------------------+
// What the ROM reads
//--------------------------------------------------------------------+

#if !defined(SOUL_SPARKLINK)
// XPI NOR option block at 0x80000400 (hpm_sdk hpm5300evk board.c): tag
// 0xFCF9, two option words: SFDP SDR read at 100 MHz; pin group 2 (the
// flash in the HPM53x1 package), chip select CA_CS0, 3.3 V. The Soul HE
// program puts the stock firmware's own block here before it writes the
// image (app/hpmisp.mjs), so the flash is set up exactly as the maker had it.
__attribute__((section(".nor_cfg_option"), used))
const uint32_t hpm_nor_cfg_option[4] = {0xfcf90002u, 0x00000005u, 0x1000u, 0x0u};

void _start(void);
extern uint32_t __app_load_addr__[];
extern uint32_t __app_offset__[];
extern uint32_t __fw_size__[];

__attribute__((section(".fw_info_table"), used))
const fw_info_table_t hpm_fw_info = {
    .offset = (uint32_t)__app_offset__,
    .size = (uint32_t)__fw_size__,
    .flags = 0, // executable, no hash
    .load_addr = (uint32_t)__app_load_addr__,
    .entry_point = (uint32_t)_start,
};

__attribute__((section(".boot_header"), used))
const boot_header_t hpm_boot_header = {
    .tag = HPM_BOOTHEADER_TAG,
    .version = 0x10,
    .length = sizeof(boot_header_t) + sizeof(fw_info_table_t),
    .flags = 0,       // no signature
    .sw_version = 0,  // never above the OTP's software version
    .fuse_version = 0,
    .fw_count = 1,
    .dc_block_offset = 0,
    .sig_block_offset = 0,
};
#else
// Behind SparkLink's bootloader (fw/hardware/hpm5300/sparklink.h): the
// bootloader has its own option block and boot header and jumps straight
// to _start at 0x80021000; none of the above is in this image.
#include "sparklink.h"
#endif

//--------------------------------------------------------------------+
// Entry
//--------------------------------------------------------------------+

int main(void);
void hpm_trap(void);

extern uint8_t __data_start__[], __data_end__[], __data_load_addr__[];
extern uint8_t __ramfunc_start__[], __ramfunc_end__[], __fast_load_addr__[];
extern uint8_t __noncacheable_init_start__[], __noncacheable_init_end__[],
    __noncacheable_init_load_addr__[];
extern uint8_t __bss_start__[], __bss_end__[];

// Byte loops on purpose: nothing here may call into code that is not yet
// in RAM, and the compiler may not turn them into memcpy / memset calls
// before .data exists (they live in flash, but stay safe either way)
__attribute__((used, optimize("no-tree-loop-distribute-patterns")))
void hpm_c_startup(void) {
  for (uint8_t *d = __data_start__, *s = __data_load_addr__; d < __data_end__;)
    *d++ = *s++;
  for (uint8_t *d = __ramfunc_start__, *s = __fast_load_addr__; d < __ramfunc_end__;)
    *d++ = *s++;
  for (uint8_t *d = __noncacheable_init_start__, *s = __noncacheable_init_load_addr__;
       d < __noncacheable_init_end__;)
    *d++ = *s++;
  for (uint8_t *d = __bss_start__; d < __bss_end__;)
    *d++ = 0;
}

__attribute__((noreturn, used)) void hpm_c_entry(void) {
  hpm_c_startup();
  // Direct trap mode, the Andes vectored-PLIC mode off (mmisc_ctl bit 1):
  // the ROM may leave either behind
  write_csr(CSR_MTVEC, (uint32_t)hpm_trap);
  clear_csr(CSR_MMISC_CTL, 2);
  main();
  while (1)
    ;
}

__attribute__((naked, section(".start"), used)) void _start(void) {
  __asm__ volatile(".option push\n"
                   ".option norelax\n"
                   "la gp, __global_pointer$\n"
                   ".option pop\n"
                   "csrw mstatus, zero\n"
                   "csrw mie, zero\n"
                   "la sp, _stack\n"
                   "j hpm_c_entry\n");
}

//--------------------------------------------------------------------+
// Traps
//--------------------------------------------------------------------+

// External interrupt dispatch (board.c): the IRQ number from the PLIC
void hpm_irq(uint32_t irq);
#if defined(SA_CHAIN)
// The machine timer (soul_hpm_hw.c: a select has settled)
void hpm_timer_irq(void);
#endif

// Last fault, for a debugger (cause, address, value)
volatile uint32_t hpm_fault[3];

__attribute__((interrupt("machine"), aligned(4), section(".isr_vector")))
void hpm_trap(void) {
  const uint32_t cause = read_csr(CSR_MCAUSE);
  if (cause & 0x80000000u) {
    if ((cause & 0x7FFFFFFFu) == 11u) {
      // Machine external: claim, run, complete (PLIC target 0 = hart 0
      // machine mode)
      const uint32_t irq = __plic_claim_irq(HPM_PLIC_BASE, HPM_PLIC_TARGET_M_MODE);
      if (irq)
        hpm_irq(irq);
      __plic_complete_irq(HPM_PLIC_BASE, HPM_PLIC_TARGET_M_MODE, irq);
    }
#if defined(SA_CHAIN)
    else if ((cause & 0x7FFFFFFFu) == 7u)
      hpm_timer_irq();
#endif
    return;
  }
  // An exception is a bug: note it and start again (a keyboard that
  // resets beats one that hangs)
  hpm_fault[0] = cause;
  hpm_fault[1] = read_csr(CSR_MEPC);
  hpm_fault[2] = read_csr(CSR_MTVAL);
#if defined(SOUL_SPARKLINK)
  // Into SparkLink's updater (its update marker), not round again
  spark_fault();
#endif
  HPM_PPOR->RESET_ENABLE |= 1u << 31;
  HPM_PPOR->SOFTWARE_RESET = 1000;
  while (1)
    ;
}
