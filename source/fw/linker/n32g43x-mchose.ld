/*
** Linker script for Soul N32G (keyboards/soul-n32g) on a Nations N32G43x
** (N32G432 / N32G435: 128 KB flash in 2 KB pages, 32 KB SRAM) behind the
** MCHOSE Ace 60's bootloader. Derived from Soul's m480-soul.ld (and so from
** at32f405-soul.ld, Artery's AT32F405xC_FLASH.ld); the sections are the same.
**
** Flash, as this firmware uses it (FLASH_SIZE = 128 KB from the n32g43x
** driver):
**   0x08000000-0x08003FFF   the maker's bootloader: not in this map
**   0x08004000-...          this image (vector table first: the bootloader
**                           starts the app here)
**   WL_BASE_ADDRESS - 4 KB  the wiring block page (2 KB, _sa_page)
**   WL_BASE_ADDRESS - 2 KB  the SOULWIRE page (2 KB, _sw_page)
**   WL_BASE_ADDRESS-128 KB  Soul settings (wear leveling)
** RAM: 32 KB; the last 16 bytes are the safety net's counters, kept across
** a reset (_board_rescue, board.c).
*/

/* Entry Point */
ENTRY(Reset_Handler)

/* Highest address of the user mode stack */
_estack = ORIGIN(RAM) + LENGTH(RAM);    /* end of RAM */
_board_rescue = _estack;
_board_bootloader_flag = _estack + 12;

/* Generate a link error if heap and stack don't fit into RAM */
_Min_Heap_Size = 0;      /* required amount of heap  */
_Min_Stack_Size = 0x800; /* required amount of stack */

N32G_PAGE = 2048;
APP_BASE = 0x08004000;
MEMORY
{
FLASH (rx)      : ORIGIN = APP_BASE, LENGTH = 0x08000000 + WL_BASE_ADDRESS - 2 * N32G_PAGE - APP_BASE
SA_PAGE (r)     : ORIGIN = 0x08000000 + WL_BASE_ADDRESS - 2 * N32G_PAGE, LENGTH = 2 * N32G_PAGE
FLASH_WL (r)    : ORIGIN = 0x08000000 + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
RAM (xrw)       : ORIGIN = 0x20000000, LENGTH = 32K - 16
}

_sa_page = ORIGIN(SA_PAGE);
_sw_page = ORIGIN(SA_PAGE) + N32G_PAGE;
_n32g_app_end_max = ORIGIN(SA_PAGE);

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
    *(.ramfunc)        /* code run from RAM (flash.c: the entry page erase) */
    *(.ramfunc*)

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
