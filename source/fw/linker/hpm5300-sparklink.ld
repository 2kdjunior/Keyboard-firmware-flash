/*
 * Soul HPM behind the SparkLink XS117 bootloader (keyboard
 * soul-hpm-sparklink, build flag SOUL_SPARKLINK; fw/hardware/hpm5300/
 * sparklink.h has the whole flash layout, docs/SPARKLINK.md the route).
 *
 * SparkLink's bootloader keeps the first 128 KB of the flash, its own XPI
 * NOR option block and boot header included. It checks the app file in the
 * 256 KB bank at 0x80020000 (4 KB header + program) and jumps to the
 * program at 0x80021000. So this image is only the program: it starts with
 * _start at 0x80021000, its info block sits at +0x40, and it must end before
 * the bootloader's backup bank at 0x80060000. The PC puts the 4 KB header in
 * front (app/sparklink.mjs, tools/sparklink_pack.py) with the keyboard's
 * own board ID.
 *
 * Soul's own pages stay where soul-hpm has them, at the top of the 1 MB
 * flash, well clear of the backup bank (0x80060000-0x8009FFFF) and the
 * stock firmware's settings (0x800A0000-0x800BFFFF), which Soul never
 * writes, so the stock firmware finds its settings when it comes back.
 *
 * RAM as soul-hpm: ILM 128 KB at 0, DLM 128 KB at 0x80000 (first 768 bytes
 * left alone). The bootloader's RAM contents are not used.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

ENTRY(_start)

BASE_ADDR = 0x80000000;
SA_SECTOR = 4096;

SPARK_APP = 0x80021000;
SPARK_BACKUP = 0x80060000;

MEMORY
{
  FLASH (rx)  : ORIGIN = SPARK_APP, LENGTH = SPARK_BACKUP - SPARK_APP
  SA_PAGE (r) : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS - 2 * SA_SECTOR, LENGTH = 2 * SA_SECTOR
  FLASH_WL (r): ORIGIN = BASE_ADDR + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
  ILM (wx)    : ORIGIN = 0x00000000, LENGTH = 128K
  DLM (w)     : ORIGIN = 0x00080300, LENGTH = 128K - 768
}

_sa_page = ORIGIN(SA_PAGE);
_sw_page = ORIGIN(SA_PAGE) + SA_SECTOR;
/* No light page on this chip (yet) */
_sl_page = 0;

__app_load_addr__ = SPARK_APP;

SECTIONS
{
  /* Nothing of the chip ROM's own: SparkLink's bootloader has them */
  /DISCARD/ : { *(.nor_cfg_option) *(.boot_header) *(.fw_info_table) }

  .start __app_load_addr__ : {
    __app_start__ = .;
    KEEP(*(.start))
    ASSERT(. <= __app_start__ + 0x40, "_start runs into the info block");
    . = 0x40;
    __spark_info__ = .;
    KEEP(*(.spark_info))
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
  ASSERT(__image_end__ <= SPARK_BACKUP, "the program runs into the bootloader's backup bank")
  ASSERT(_start == SPARK_APP, "_start must be at 0x80021000")
  ASSERT(__spark_info__ == SPARK_APP + 0x40, "info block not at +0x40")
  ASSERT(_sa_page >= 0x800C0000, "Soul's pages must stay above the stock settings")
}
