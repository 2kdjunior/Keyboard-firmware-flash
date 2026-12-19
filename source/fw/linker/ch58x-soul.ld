/*
 * Soul CH58x (WCH CH584 / CH585, sold as RongYuan "RY6602" / "RY6609"),
 * behind RongYuan's own boot. build.py passes (--defsym):
 *
 *   FLASH_SIZE       end of what Soul uses (code flash offset): 0x60000,
 *                    where the RongYuan boot's rewrite area ends
 *   WL_BASE_ADDRESS  start of the wear-levelling settings store (offset)
 *   RAM_SIZE         RAM the build links for (from 0x20000000)
 *
 * Code flash (memory-mapped at 0), as the RongYuan boot sees it
 * (docs/CH58X.md):
 *
 *   0x00000-0x03FFF  RongYuan boot (never written)
 *   0x04000-0x04FFF  flag page: 0x55AA55AA at 0x4000 = "stay in the boot",
 *                    the device id at 0x4004 (written only to enter the boot)
 *   0x05000-...      the program the boot starts: Soul's image. Vector
 *                    table at 0x5000, Soul's info block at 0x51A0, the
 *                    16-byte chip label the boot checks at 0x5300
 *   ...-0x5FFFF      Soul's own pages: wiring block (4 KB), SOULWIRE (4 KB),
 *                    settings (wear levelling) up to FLASH_SIZE
 *   0x60000-0x6FFFF  the stock firmware's own area (never written by Soul)
 *
 * The boot erases 0x5000 .. 0x5FFFF before it writes a new program, so the
 * PC side reads Soul's pages first and sends them back inside the next
 * image (app/ry6602.mjs).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

ENTRY(_ch58x_vectors)

APP_ORIGIN = 0x5000;
PAGE_4K = 4096;
OWN_PAGES = 2 * PAGE_4K;
STACK_MIN = 3072;

MEMORY
{
  FLASH (rx) : ORIGIN = APP_ORIGIN, LENGTH = WL_BASE_ADDRESS - OWN_PAGES - APP_ORIGIN
  RAM (xrw)  : ORIGIN = 0x20000000, LENGTH = RAM_SIZE
}

_estack = ORIGIN(RAM) + LENGTH(RAM);
_ch58x_ram_kb = RAM_SIZE / 1024;
/* The wiring block page and the SOULWIRE page, then the settings */
_sa_page = WL_BASE_ADDRESS - OWN_PAGES;
_sw_page = _sa_page + PAGE_4K;
_ch58x_own_flash = _sa_page;

SECTIONS
{
  /* Vector table (entry 0 = the jump to the reset code) at 0x5000, Soul's
     info block at +0x1A0, the RongYuan chip label at +0x300 */
  .vectors :
  {
    KEEP(*(.vectors))
    . = 0x1A0;
    KEEP(*(.ch58xinfo))
    . = 0x300;
    KEEP(*(.ch58xlabel))
    . = ALIGN(4);
  } >FLASH

  .text :
  {
    . = ALIGN(4);
    *(.text.ch58x_reset)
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

  /* Code that runs while the flash controller is busy (flash.c) */
  .highcode : ALIGN(4)
  {
    _highcode_vma = .;
    *(.highcode)
    *(.highcode*)
    . = ALIGN(4);
    _ehighcode = .;
  } >RAM AT>FLASH
  _highcode_lma = LOADADDR(.highcode);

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

  _ch58x_app_end = LOADADDR(.data) + SIZEOF(.data);
}

ASSERT(_end + STACK_MIN <= _estack, "Soul CH58x: not enough RAM left for the stack")
ASSERT(_ch58x_app_end <= WL_BASE_ADDRESS - OWN_PAGES, "Soul CH58x: code runs into the wiring pages")
ASSERT(FLASH_SIZE == 0x60000, "Soul CH58x: Soul's pages must end where the RongYuan boot's area ends")
ASSERT(_ch58x_own_flash % PAGE_4K == 0, "Soul CH58x: own pages must start on a 4 KB boundary")
