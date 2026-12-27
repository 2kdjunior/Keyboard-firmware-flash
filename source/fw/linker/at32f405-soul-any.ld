/*
** Soul AT32 behind a keyboard maker's own updater (include/soul_vendor.h).
** build.py passes, as --defsym:
**   APP_ORIGIN       where the maker's bootloader starts the app (vector table)
**   VENDOR_HDR_SIZE  bytes of maker header just before it (RongYuan 0x200)
**   FLASH_SIZE       end of Soul's area (wear-leveling ends here)
**   WL_BASE_ADDRESS  start of the wear-leveling area; the wiring block page
**                    sits just below it, or two pages below it with
**   SW_PAGE_SIZE     2048: the SOULWIRE page between them (0: none)
** (the movable build, include/soul_any.h: build.py links it at several
** addresses)
** 96 KB RAM; the top 32 bytes are kept for the maker's updater flag (top word)
** and Soul's start-up counters when the battery-domain registers are missing.
*/
/* Entry Point */
ENTRY(Reset_Handler)

/* Highest address of the user mode stack */
_estack = ORIGIN(RAM) + LENGTH(RAM);    /* end of RAM */
_board_rescue = _estack;                 /* 0x20017FE0: 4 words */
_board_bootloader_flag = 0x20017FFC;     /* not used here */


/* Generate a link error if heap and stack don't fit into RAM */
_Min_Heap_Size = 0x200;      /* required amount of heap  */
_Min_Stack_Size = 0x400; /* required amount of stack */


/* Specify the memory areas */
BASE_ADDR = 0x08000000;
MEMORY
{
FLASH (rx)      : ORIGIN = APP_ORIGIN - VENDOR_HDR_SIZE, LENGTH = BASE_ADDR + WL_BASE_ADDRESS - 2048 - SW_PAGE_SIZE - (APP_ORIGIN - VENDOR_HDR_SIZE)
SA_PAGE (r)     : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS - 2048 - SW_PAGE_SIZE, LENGTH = 2048 + SW_PAGE_SIZE
FLASH_WL (r)    : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
RAM (xrw)       : ORIGIN = 0x20000000, LENGTH = 96K - 32
}

/* Soul AT32: the wiring block page, below the wear-leveling area (and below
   the SOULWIRE page when there is one). It is not part of the image: the key
   finder writes it on the keyboard. */
_sa_page = ORIGIN(SA_PAGE);
/* The universal finder's SOULWIRE page (soul_wiring.h), right after it, when
   build.py passes SW_PAGE_SIZE = 2048 (Soul AT32 key finder builds; 0 for
   fixed boards: then _sw_page is 0, which the flash guard refuses). Both
   pages sit between the program and the settings. */
/* The same places as flash offsets, for the C code (soul_any_link.h) */
_any_wl_off = WL_BASE_ADDRESS;
_any_end_off = FLASH_SIZE;
_sw_page = SW_PAGE_SIZE ? ORIGIN(SA_PAGE) + 2048 : 0;
/* The light page (src/soul_light.c), when build.py passes LIGHT_PAGE_SIZE =
   2048 (_soul.light_page): right after the settings, at FLASH_SIZE, outside
   the wear-levelling area (which always ends at FLASH_SIZE). 0: none. */
_sl_page = LIGHT_PAGE_SIZE ? BASE_ADDR + FLASH_SIZE : 0;

/* Define output sections */
SECTIONS
{
  /* The maker's header (RongYuan: "AT32F405 8KMKB", zero padded) */
  .vendor_header :
  {
    KEEP(*(.vendor_header))
    . = VENDOR_HDR_SIZE;
  } >FLASH

  /* The startup code goes first into FLASH */
  .isr_vector :
  {
    . = ALIGN(4);
    _soul_app_start = .;
    KEEP(*(.isr_vector)) /* Startup code */
    . = ALIGN(4);
  } >FLASH
  ASSERT(_soul_app_start == APP_ORIGIN, "vector table is not at APP_ORIGIN")

  /* Soul's image header (length + CRC, filled in by build.py) */
  .soul_image :
  {
    . = ALIGN(4);
    KEEP(*(.soul_image))
    KEEP(*(.soul_any))
    /* The start-up test build's Reset_Handler, inside the first page like
       the stock firmware's (empty otherwise) */
    KEEP(*(.soul_entry))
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
    *(.ramfunc)        /* code that must run from RAM (soul_vendor_hw.c) */
    *(.ramfunc*)
    . = ALIGN(4);
    _sramfunc_end = .;
    *(.data)           /* .data sections */
    *(.data*)          /* .data* sections */

    . = ALIGN(4);
    _edata = .;        /* define a global symbol at data end */
  } >RAM AT> FLASH

  /* End of what is written to flash (build.py checks it against the file) */
  _soul_app_end = LOADADDR(.data) + SIZEOF(.data);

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
