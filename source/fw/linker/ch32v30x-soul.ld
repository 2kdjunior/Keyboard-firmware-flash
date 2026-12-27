/*
 * Soul CH32V (WCH CH32V303 / V305 / V307): one linker script for every
 * place the image can go. build.py passes (--defsym):
 *
 *   APP_ORIGIN       flash offset of the image: 0 at the bottom of flash
 *                    (WCH ISP route), 0x4000 behind the XSYD bootloader,
 *                    0x5000 behind the MCHOSE one
 *   FLASH_SIZE       end of what Soul uses (offset), the settings end there
 *   WL_BASE_ADDRESS  start of the wear-levelling settings store (offset)
 *   RAM_SIZE         RAM the build links for (from 0x20000000)
 *
 * The code is linked in the low alias (0x00000000 + offset): what the chip
 * runs from after a reset and what WCH's and the makers' images use. The
 * flash pages Soul reads and writes are addressed at 0x08000000 + offset,
 * where the flash controller wants them.
 *
 * Flash, from APP_ORIGIN:  code | wiring block page (4 KB) | SOULWIRE page
 * (4 KB) | settings (wear levelling) up to FLASH_SIZE. Every page Soul
 * writes is its own (flash.c refuses anything below the wiring block page).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

ENTRY(_ch32_vectors)

PAGE_4K = 4096;
OWN_PAGES = 2 * PAGE_4K;
STACK_MIN = 2816; /* the deepest path is about 2.5 KB (key finder) */

MEMORY
{
  FLASH (rx) : ORIGIN = APP_ORIGIN, LENGTH = WL_BASE_ADDRESS - OWN_PAGES - APP_ORIGIN
  RAM (xrw)  : ORIGIN = 0x20000000, LENGTH = RAM_SIZE
}

_estack = ORIGIN(RAM) + LENGTH(RAM);
_ch32_app_origin = APP_ORIGIN;
_ch32_ram_kb = RAM_SIZE / 1024;
/* The wiring block page and the SOULWIRE page, then the settings */
_sa_page = 0x08000000 + WL_BASE_ADDRESS - OWN_PAGES;
_sw_page = _sa_page + PAGE_4K;
_ch32_own_flash = _sa_page;

SECTIONS
{
  /* Vector table (entry 0 = the jump to the reset code) at the image start,
     then the image info block at offset 0x1A0 */
  .vectors :
  {
    KEEP(*(.vectors))
    . = 0x1A0;
    KEEP(*(.ch32info))
    . = ALIGN(4);
  } >FLASH

  .text :
  {
    . = ALIGN(4);
    *(.text.ch32_reset)
    *(.text)
    *(.text*)
    *(.rodata)
    *(.rodata*)
    *(.srodata)
    *(.srodata*)
    . = ALIGN(4);
  } >FLASH

  .init_array :
  {
    PROVIDE_HIDDEN(__init_array_start = .);
    KEEP(*(SORT(.init_array.*)))
    KEEP(*(.init_array))
    PROVIDE_HIDDEN(__init_array_end = .);
  } >FLASH

  .data : ALIGN(4)
  {
    _data_vma = .;
    *(.data)
    *(.data*)
    . = ALIGN(8);
    PROVIDE(__global_pointer$ = . + 0x800);
    *(.sdata)
    *(.sdata*)
    . = ALIGN(4);
    _edata = .;
  } >RAM AT>FLASH
  _data_lma = LOADADDR(.data);

  .bss (NOLOAD) : ALIGN(4)
  {
    _sbss = .;
    *(.sbss)
    *(.sbss*)
    *(.bss)
    *(.bss*)
    *(COMMON)
    . = ALIGN(4);
    _ebss = .;
  } >RAM

  /* Kept across a software reset (the USB port try, board.c) */
  .noinit (NOLOAD) : ALIGN(4)
  {
    *(.noinit)
    *(.noinit*)
    . = ALIGN(4);
  } >RAM

  _end = .;
  PROVIDE(end = .);

  /DISCARD/ :
  {
    *(.eh_frame)
    *(.comment)
  }

  _ch32_app_end = LOADADDR(.data) + SIZEOF(.data);
}

ASSERT(_end + STACK_MIN <= _estack, "Soul CH32V: not enough RAM left for the stack")
ASSERT(APP_ORIGIN % 1024 == 0, "Soul CH32V: the image must start on a 1 KB boundary")
ASSERT(_ch32_app_end <= WL_BASE_ADDRESS - OWN_PAGES, "Soul CH32V: code runs into the wiring pages")
