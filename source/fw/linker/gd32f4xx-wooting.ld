/*
** Linker script for the GD32F4xx driver behind the Wooting factory bootloader
** (Wooting 80HE, GD32F425, 1 MB flash, 192 KB RAM at 0x20000000 as openwoot's
** memory.x). Derived from Soul's stm32f405xg.ld (STMicroelectronics,
** BSD 3-Clause, see the attention notice there).
**
** Flash, as the Wooting bootloader and this firmware use it:
**   0x08000000-0x08007FFF  Wooting bootloader            never written
**   0x08008000-...         this image (APP_OFFSET)       written only by the bootloader
**   ...-0x0807FFFF         end of the zero-wait area: all of the image must
**                          lie below it (openwoot measured code beyond it
**                          running about 20 times slower)
**   0x080C0000-0x080DFFFF  sector 10: Soul settings (WL_BASE_ADDRESS)
**   0x080E0000-0x080FFFFF  sector 11: Wooting serial page 0x080FE000 and the
**                          bootloader's completion marker 0x080FF000; outside
**                          this firmware's flash map
*/

/* Entry Point */
ENTRY(Reset_Handler)

/* Highest address of the user mode stack */
_estack = ORIGIN(RAM) + LENGTH(RAM); /* end of "RAM" Ram type memory */
/* The top 16 bytes of RAM (0x2002FFF0-0x2002FFFF) stay outside "RAM" but
   are no longer used: earlier builds kept their start counters there, but
   Wooting's bootloader runs before Soul with its own stack, probably at the
   top of RAM, so they would not survive a reset. Since 2.12 the counters
   live in RTC backup register 19 (board.c), next to the bootloader's own
   update-mode mailbox in registers 0-2. */
_board_rescue = _estack;

_Min_Heap_Size = 0x200; /* required amount of heap */
_Min_Stack_Size = 0x400; /* required amount of stack */

/* Memories definition */
BASE_ADDR = 0x8000000;
ZERO_WAIT_END = 0x80000;
MEMORY
{
  /* APP_OFFSET skips the Wooting bootloader; the image ends at the zero-wait limit */
  FLASH    (rx)   : ORIGIN = BASE_ADDR + APP_OFFSET, LENGTH = MIN(WL_BASE_ADDRESS, ZERO_WAIT_END) - APP_OFFSET
  FLASH_WL (r)    : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
  RAM    (xrw)    : ORIGIN = 0x20000000, LENGTH = 192K - 16 /* Reserve 16 bytes (keeps _estack 8-aligned), see above */
}

/* Sections */
SECTIONS
{
  /* The startup code into "FLASH" Rom type memory */
  .isr_vector :
  {
    . = ALIGN(4);
    KEEP(*(.isr_vector)) /* Startup code */
    . = ALIGN(4);
  } >FLASH

  /* The program code and other data into "FLASH" Rom type memory */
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

  /* Constant data into "FLASH" Rom type memory */
  .rodata :
  {
    . = ALIGN(4);
    *(.rodata)         /* .rodata sections (constants, strings, etc.) */
    *(.rodata*)        /* .rodata* sections (constants, strings, etc.) */
    . = ALIGN(4);
  } >FLASH

  .ARM.extab   : {
    . = ALIGN(4);
    *(.ARM.extab* .gnu.linkonce.armextab.*)
    . = ALIGN(4);
  } >FLASH

  .ARM : {
    . = ALIGN(4);
    __exidx_start = .;
    *(.ARM.exidx*)
    __exidx_end = .;
    . = ALIGN(4);
  } >FLASH

  .preinit_array     :
  {
    . = ALIGN(4);
    PROVIDE_HIDDEN (__preinit_array_start = .);
    KEEP (*(.preinit_array*))
    PROVIDE_HIDDEN (__preinit_array_end = .);
    . = ALIGN(4);
  } >FLASH

  .init_array :
  {
    . = ALIGN(4);
    PROVIDE_HIDDEN (__init_array_start = .);
    KEEP (*(SORT(.init_array.*)))
    KEEP (*(.init_array*))
    PROVIDE_HIDDEN (__init_array_end = .);
    . = ALIGN(4);
  } >FLASH

  .fini_array :
  {
    . = ALIGN(4);
    PROVIDE_HIDDEN (__fini_array_start = .);
    KEEP (*(SORT(.fini_array.*)))
    KEEP (*(.fini_array*))
    PROVIDE_HIDDEN (__fini_array_end = .);
    . = ALIGN(4);
  } >FLASH

  /* Used by the startup to initialize data */
  _sidata = LOADADDR(.data);

  /* Initialized data sections into "RAM" Ram type memory */
  .data :
  {
    . = ALIGN(4);
    _sdata = .;        /* create a global symbol at data start */
    *(.data)           /* .data sections */
    *(.data*)          /* .data* sections */
    *(.RamFunc)        /* .RamFunc sections */
    *(.RamFunc*)       /* .RamFunc* sections */

    . = ALIGN(4);
    _edata = .;        /* define a global symbol at data end */

  } >RAM AT> FLASH

  /* End of the image in flash (build.py checks it) */
  _app_end = LOADADDR(.data) + SIZEOF(.data);

  /* Uninitialized data section into "RAM" Ram type memory */
  . = ALIGN(4);
  .bss :
  {
    /* This is used by the startup in order to initialize the .bss section */
    _sbss = .;         /* define a global symbol at bss start */
    __bss_start__ = _sbss;
    *(.bss)
    *(.bss*)
    *(COMMON)

    . = ALIGN(4);
    _ebss = .;         /* define a global symbol at bss end */
    __bss_end__ = _ebss;
  } >RAM

  /* User_heap_stack section, used to check that there is enough "RAM" Ram  type memory left */
  ._user_heap_stack :
  {
    . = ALIGN(8);
    PROVIDE ( end = . );
    PROVIDE ( _end = . );
    . = . + _Min_Heap_Size;
    . = . + _Min_Stack_Size;
    . = ALIGN(8);
  } >RAM

  /* Remove information from the compiler libraries */
  /DISCARD/ :
  {
    libc.a ( * )
    libm.a ( * )
    libgcc.a ( * )
  }

  .ARM.attributes 0 : { *(.ARM.attributes) }
}
