/*
** Linker script for Soul M480 (keyboards/soul-m480) on a Nuvoton M480 /
** M484: APROM at 0 (4 KB pages), SRAM at 0x20000000. Derived from Soul's
** at32f405-soul.ld (Artery's AT32F405xC_FLASH.ld, see there); the sections
** are the same.
**
** APROM, as this firmware uses it (FLASH_SIZE = 256 KB from the m480 driver,
** bank 0 only, so a data flash the maker set up at the top is never met):
**   0x00000000-...          this image (vector table at 0)
**   WL_BASE_ADDRESS - 8 KB  the wiring block page (4 KB, _sa_page)
**   WL_BASE_ADDRESS - 4 KB  the SOULWIRE page (4 KB, _sw_page)
**   WL_BASE_ADDRESS-256 KB  Soul settings (wear leveling)
** Each block has a whole 4 KB page: an M480 page erase never takes the
** other one. The LDROM (0x00100000, 4 KB) and the CONFIG words
** (0x00300000) are not in this map and are never written.
*/

/* Entry Point */
ENTRY(Reset_Handler)

/* Highest address of the user mode stack */
_estack = ORIGIN(RAM) + LENGTH(RAM);    /* end of RAM */
_board_bootloader_flag = _estack;

/* Generate a link error if heap and stack don't fit into RAM */
_Min_Heap_Size = 0x200;      /* required amount of heap  */
_Min_Stack_Size = 0x800; /* required amount of stack */

M480_PAGE = 4096;
BASE_ADDR = 0x00000000;
MEMORY
{
FLASH (rx)      : ORIGIN = BASE_ADDR, LENGTH = WL_BASE_ADDRESS - 2 * M480_PAGE
SA_PAGE (r)     : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS - 2 * M480_PAGE, LENGTH = 2 * M480_PAGE
FLASH_WL (r)    : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
/* 128 KB: every M48x with 512 KB has at least this much (the M484 160 KB);
   8 bytes kept free at the top (the stack stays 8-byte aligned) */
RAM (xrw)       : ORIGIN = 0x20000000, LENGTH = 128K - 8
}

_sa_page = ORIGIN(SA_PAGE);
_sw_page = ORIGIN(SA_PAGE) + M480_PAGE;

/* Define output sections */
SECTIONS
{
  /* The startup code goes first into FLASH */
  .isr_vector :
  {
    . = ALIGN(4);
    KEEP(*(.isr_vector)) /* Startup code */
    . = ALIGN(4);
  } >FLASH

  /* The program code and other data goes into FLASH */
  .text :
  {
    . = ALIGN(4);
    *(.text)           /* .text sections (code) */
    *(.text*)          /* .text* sections (code) */
    *(.glue_7)         /* glue arm to thumb code */
    *(.glue_7t)        /* glue thumb to arm code */
    *(.eh_frame)

    KEEP (*(.init))
    KEEP (*(.fini))

    . = ALIGN(4);
    _etext = .;        /* define a global symbols at end of code */
  } >FLASH

  /* Constant data goes into FLASH */
  .rodata :
  {
    . = ALIGN(4);
    *(.rodata)         /* .rodata sections (constants, strings, etc.) */
    *(.rodata*)        /* .rodata* sections (constants, strings, etc.) */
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

  /* used by the startup to initialize data */
  _sidata = LOADADDR(.data);

  /* Initialized data sections goes into RAM, load LMA copy after code */
  .data : 
  {
    . = ALIGN(4);
    _sdata = .;        /* create a global symbol at data start */
    *(.data)           /* .data sections */
    *(.data*)          /* .data* sections */

    . = ALIGN(4);
    _edata = .;        /* define a global symbol at data end */
  } >RAM AT> FLASH

  /* Uninitialized data section */
  . = ALIGN(4);
  /* Kept across a reset (the USB port the board is trying next) */
  .noinit (NOLOAD) :
  {
    . = ALIGN(4);
    *(.noinit)
    *(.noinit*)
    . = ALIGN(4);
  } >RAM

  .bss :
  {
    /* This is used by the startup in order to initialize the .bss secion */
    _sbss = .;         /* define a global symbol at bss start */
    __bss_start__ = _sbss;
    *(.bss)
    *(.bss*)
    *(COMMON)

    . = ALIGN(4);
    _ebss = .;         /* define a global symbol at bss end */
    __bss_end__ = _ebss;
  } >RAM

  /* User_heap_stack section, used to check that there is enough RAM left */
  ._user_heap_stack :
  {
    . = ALIGN(8);
    PROVIDE ( end = . );
    PROVIDE ( _end = . );
    . = . + _Min_Heap_Size;
    . = . + _Min_Stack_Size;
    . = ALIGN(8);
  } >RAM

  /* Remove information from the standard libraries */
  /DISCARD/ :
  {
    libc.a ( * )
    libm.a ( * )
    libgcc.a ( * )
  }

  .ARM.attributes 0 : { *(.ARM.attributes) }
}
