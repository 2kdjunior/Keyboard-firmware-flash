/*
** Linker script for Soul N32H48x (keyboards/soul-n32h) behind the maker's
** own bootloader on a Nations N32H48x (Luminkey Magger60 HE; MCHOSE's N32H
** boards). Sections as Soul's m480-soul.ld (from Artery's
** AT32F405xC_FLASH.ld); the layout is this chip's. See docs/NATIONS.md.
**
** Flash (512 KB, 8 KB sectors), as this firmware uses it:
**   0x08000000-0x08007FFF  the maker's bootloader (never written)
**   0x08008000-0x08027FFF  this image (vector table first; 128 KB at most)
**   0x08028000-0x08029FFF  the app-ID block: the PC appends the keyboard's
**                          own copy (from its stock read-back) to the image
**   0x0802A000-0x0803FFFF  the maker's settings (never written, except one
**                          bit of 0x0802C000 to go to the updater)
**   0x08040000-...         the stock firmware's data tail, then unused
**   N32H_OWN               the wiring block page (8 KB, _sa_page), the
**                          SOULWIRE page (8 KB, _sw_page), then Soul's
**                          settings, stored doubled (board_def.h), to the
**                          end of the flash
** RAM (160 KB): Soul's below 0x20025F00; 0x20025F00 the rescue block (the
** address open-magger60 found kept across a reset through the bootloader);
** the top 8 KB left to the bootloader.
*/

ENTRY(Reset_Handler)

_Min_Heap_Size = 0x200;
_Min_Stack_Size = 0x1000;

N32H_SECTOR = 8192;
N32H_APP = 0x08008000;
N32H_OWN = 0x08000000 + FLASH_SIZE - 2 * (FLASH_SIZE - WL_BASE_ADDRESS) - 2 * N32H_SECTOR;

MEMORY
{
FLASH (rx)      : ORIGIN = N32H_APP, LENGTH = 0x20000
SA_PAGE (r)     : ORIGIN = N32H_OWN, LENGTH = 2 * N32H_SECTOR
RAM (xrw)       : ORIGIN = 0x20000000, LENGTH = 0x25F00
RESCUE (rw)     : ORIGIN = 0x20025F00, LENGTH = 0x100
}

_estack = ORIGIN(RAM) + LENGTH(RAM);
_sa_page = ORIGIN(SA_PAGE);
_sw_page = ORIGIN(SA_PAGE) + N32H_SECTOR;

/* Past everything a stock image of these boards uses (0x08040128) */
ASSERT(N32H_OWN >= 0x08042000, "Soul's own pages run into the stock data")

SECTIONS
{
  .isr_vector :
  {
    . = ALIGN(4);
    _soul_app_start = .;
    KEEP(*(.isr_vector))
    . = ALIGN(4);
  } >FLASH
  ASSERT(_soul_app_start == N32H_APP, "vector table is not at 0x08008000")

  /* soul_image right after the vector table (build.py fills it in) */
  .soul_image :
  {
    . = ALIGN(4);
    KEEP(*(.soul_image))
    . = ALIGN(4);
  } >FLASH

  .text :
  {
    . = ALIGN(4);
    *(.text)
    *(.text*)
    *(.glue_7)
    *(.glue_7t)
    *(.eh_frame)

    KEEP (*(.init))
    KEEP (*(.fini))

    . = ALIGN(4);
    _etext = .;
  } >FLASH

  .rodata :
  {
    . = ALIGN(4);
    *(.rodata)
    *(.rodata*)
    . = ALIGN(4);
  } >FLASH

  .ARM.extab   : { *(.ARM.extab* .gnu.linkonce.armextab.*) } >FLASH
  .ARM : {
    __exidx_start = .;
    *(.ARM.exidx*)
    __exidx_end = .;
  } >FLASH

  .preinit_array     :
  {
    PROVIDE_HIDDEN (__preinit_array_start = .);
    KEEP (*(.preinit_array*))
    PROVIDE_HIDDEN (__preinit_array_end = .);
  } >FLASH
  .init_array :
  {
    PROVIDE_HIDDEN (__init_array_start = .);
    KEEP (*(SORT(.init_array.*)))
    KEEP (*(.init_array*))
    PROVIDE_HIDDEN (__init_array_end = .);
  } >FLASH
  .fini_array :
  {
    PROVIDE_HIDDEN (__fini_array_start = .);
    KEEP (*(SORT(.fini_array.*)))
    KEEP (*(.fini_array*))
    PROVIDE_HIDDEN (__fini_array_end = .);
  } >FLASH

  _sidata = LOADADDR(.data);

  .data :
  {
    . = ALIGN(8);
    _sdata = .;
    *(.ramfunc)        /* the 8-byte flash writes run from RAM (flash.c) */
    *(.ramfunc*)
    *(.data)
    *(.data*)
    . = ALIGN(4);
    _edata = .;
  } >RAM AT> FLASH

  _soul_app_end = LOADADDR(.data) + SIZEOF(.data);
  ASSERT(_soul_app_end <= 0x08028000, "image runs into the app-ID block")

  . = ALIGN(4);
  .noinit (NOLOAD) :
  {
    . = ALIGN(4);
    *(.noinit)
    *(.noinit*)
    . = ALIGN(4);
  } >RAM

  .bss :
  {
    _sbss = .;
    __bss_start__ = _sbss;
    *(.bss)
    *(.bss*)
    *(COMMON)
    . = ALIGN(4);
    _ebss = .;
    __bss_end__ = _ebss;
  } >RAM

  ._user_heap_stack :
  {
    . = ALIGN(8);
    PROVIDE ( end = . );
    PROVIDE ( _end = . );
    . = . + _Min_Heap_Size;
    . = . + _Min_Stack_Size;
    . = ALIGN(8);
  } >RAM

  .n32h_rescue (NOLOAD) :
  {
    KEEP(*(.n32h_rescue))
  } >RESCUE

  /DISCARD/ :
  {
    libc.a ( * )
    libm.a ( * )
    libgcc.a ( * )
  }

  .ARM.attributes 0 : { *(.ARM.attributes) }
}
