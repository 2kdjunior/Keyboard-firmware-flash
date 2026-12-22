/*
 * Soul on the HPMicro HPM5300 (driver "hpm5300"): the image runs in place
 * from the 1 MB flash in the package (XPI0, mapped at 0x80000000).
 *
 * Layout the chip's ROM expects (HPMicro hpm_sdk flash_xip.ld, BSD-3):
 *   0x80000400  XPI NOR option block (how the ROM talks to the flash)
 *   0x80001000  boot header + firmware info table (tag 0xBF)
 *   0x80003000  the program (entry _start)
 * Then, at the end of the flash, Soul's own pages:
 *   _sa_page    wiring block (4 KB sector, the block uses 2 KB of it)
 *   _sw_page    the universal finder's SOULWIRE block (next 4 KB sector)
 *   WL_BASE_ADDRESS .. FLASH_SIZE  the settings (wear levelling)
 * Each block has a whole 4 KB sector: the flash erases 4 KB at a time.
 *
 * RAM: ILM (128 KB at 0) holds the code that must not run from flash while
 * the flash is written (.fast), DLM (128 KB at 0x80000) data, bss, stack.
 * The first 768 bytes of DLM are left alone, as hpm_sdk does.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

ENTRY(_start)

BASE_ADDR = 0x80000000;
SA_SECTOR = 4096;

MEMORY
{
  FLASH (rx)  : ORIGIN = BASE_ADDR, LENGTH = WL_BASE_ADDRESS - 2 * SA_SECTOR
  SA_PAGE (r) : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS - 2 * SA_SECTOR, LENGTH = 2 * SA_SECTOR
  FLASH_WL (r): ORIGIN = BASE_ADDR + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
  ILM (wx)    : ORIGIN = 0x00000000, LENGTH = 128K
  DLM (w)     : ORIGIN = 0x00080300, LENGTH = 128K - 768
}

_sa_page = ORIGIN(SA_PAGE);
_sw_page = ORIGIN(SA_PAGE) + SA_SECTOR;
/* No light page on this chip (yet) */
_sl_page = 0;

__nor_cfg_option_load_addr__ = BASE_ADDR + 0x400;
__boot_header_load_addr__ = BASE_ADDR + 0x1000;
__app_load_addr__ = BASE_ADDR + 0x3000;
__app_offset__ = __app_load_addr__ - __boot_header_load_addr__;

SECTIONS
{
  .nor_cfg_option __nor_cfg_option_load_addr__ : {
    KEEP(*(.nor_cfg_option))
  } > FLASH

  .boot_header __boot_header_load_addr__ : {
    __boot_header_start__ = .;
    KEEP(*(.boot_header))
    KEEP(*(.fw_info_table))
    __boot_header_end__ = .;
  } > FLASH

  .start __app_load_addr__ : {
    __app_start__ = .;
    KEEP(*(.start))
    . = ALIGN(8);
  } > FLASH

  .text : {
    . = ALIGN(8);
    *(.text)
    *(.text*)
    *(.rodata)
    *(.rodata*)
    *(.srodata)
    *(.srodata*)
    KEEP(*(.init))
    KEEP(*(.fini))
    . = ALIGN(8);
  } > FLASH

  .eh_frame : { KEEP(*(.eh_frame)) } > FLASH

  . = ALIGN(8);
  PROVIDE(__etext = .);
  PROVIDE(_etext = .);
  PROVIDE(etext = .);

  __data_load_addr__ = etext;
  .data : AT(__data_load_addr__) ALIGN(8) {
    __data_start__ = .;
    __global_pointer$ = . + 0x800;
    *(.data)
    *(.data*)
    *(.sdata)
    *(.sdata*)
    . = ALIGN(8);
    PROVIDE(__preinit_array_start = .);
    KEEP(*(.preinit_array))
    PROVIDE(__preinit_array_end = .);
    PROVIDE(__init_array_start = .);
    KEEP(*(SORT_BY_INIT_PRIORITY(.init_array.*)))
    KEEP(*(.init_array))
    PROVIDE(__init_array_end = .);
    PROVIDE(__fini_array_start = .);
    KEEP(*(.fini_array))
    PROVIDE(__fini_array_end = .);
    . = ALIGN(8);
    __data_end__ = .;
  } > DLM

  /* Code that runs while the flash is busy (flash writes, the trap
     handler, TinyUSB's interrupt path): copied to ILM at start */
  __fast_load_addr__ = etext + SIZEOF(.data);
  .fast : AT(__fast_load_addr__) ALIGN(8) {
    __ramfunc_start__ = .;
    *(.fast)
    *(.fast.*)
    *(.isr_vector)
    . = ALIGN(8);
    __ramfunc_end__ = .;
  } > ILM

  __noncacheable_init_load_addr__ = etext + SIZEOF(.data) + SIZEOF(.fast);
  .noncacheable.init : AT(__noncacheable_init_load_addr__) ALIGN(8) {
    __noncacheable_init_start__ = .;
    KEEP(*(.noncacheable.init))
    KEEP(*(.noncacheable.init.*))
    . = ALIGN(8);
    __noncacheable_init_end__ = .;
  } > DLM

  __image_end__ = __noncacheable_init_load_addr__ + SIZEOF(.noncacheable.init);

  .bss (NOLOAD) : ALIGN(8) {
    __bss_start__ = .;
    *(.bss)
    *(.bss*)
    *(.sbss*)
    *(.scommon)
    *(COMMON)
    /* USB buffers: DLM is not cached, so these need no cache upkeep */
    KEEP(*(.noncacheable))
    KEEP(*(.noncacheable.non_init))
    KEEP(*(.noncacheable.bss))
    KEEP(*(.noncacheable.bss.*))
    KEEP(*(.fast_ram))
    KEEP(*(.fast_ram.bss))
    . = ALIGN(8);
    __bss_end__ = .;
    _end = .;
  } > DLM

  .noinit (NOLOAD) : ALIGN(8) {
    *(.noinit)
    *(.noinit*)
  } > DLM

  .heap (NOLOAD) : ALIGN(8) {
    __heap_start__ = .;
    . += 0x400;
    __heap_end__ = .;
    PROVIDE(end = __heap_start__);
  } > DLM

  .stack (NOLOAD) : ALIGN(16) {
    __stack_base__ = .;
    . += 0x2000;
    . = ALIGN(16);
    PROVIDE(_stack = .);
  } > DLM

  __fw_size__ = __image_end__ - __app_load_addr__;
  _soul_app_end = __image_end__;
  ASSERT(__image_end__ <= ORIGIN(SA_PAGE), "the program runs into Soul's pages")
  ASSERT(_sa_page % 4096 == 0, "wiring page not on a sector")
  ASSERT(__app_offset__ == 0x2000, "app must start 8 KB after the boot header")
}
