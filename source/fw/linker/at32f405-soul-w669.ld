/*
** Soul AT32 behind Witmod's W669 bootloader (AULA WIN 60 / 68 HE standard,
** KP-TE153, Redragon K673 / K686 / K552-M): include/soul_vendor.h.
**
** AT32F405RCT7, 256 KB flash in 2 KB sectors. What the bootloader imposes:
**   0x08000000-0x08003FFF  its own 16 KB (it never writes there)
**   0x08004000             the app's vector table (it jumps here)
**   0x08010000             its header: 0x5AA57733 + pointer to the info block
**   0x08021800-0x08021FFF  Witmod's identity record (it never erases it)
** An update erases everything else from 0x08004000 up. So:
**   FLASH_A  0x08004000-0x0800FFFF  vectors, Soul's image header, the start-up
**                                   and safety-net code first, then code
**   W669_HDR 0x08010000-0x080107FF  the bootloader's header + info block ONLY
**                                   (Soul's way to the updater erases it)
**   FLASH_B  0x08010800-0x080217FF  the rest of the code, .data's load copy last
**   (0x08021800-0x08021FFF  Witmod's identity record: nothing here)
**   then the wiring block page, the SOULWIRE page, the settings and the light
**   page, all above 0x08022000 (build.py: flash_kb 254 puts them at
**   0x08036000-0x0803FFFF).
** The code is split over FLASH_A and FLASH_B by the linker
** (--enable-non-contiguous-regions, which build.py passes for this script).
**
** build.py passes, as --defsym: APP_ORIGIN (0x08004000), VENDOR_HDR_SIZE (0),
** FLASH_SIZE, WL_BASE_ADDRESS, SW_PAGE_SIZE, LIGHT_PAGE_SIZE.
** 96 KB RAM; the top 32 bytes are kept for Soul's start-up counters when the
** battery-domain registers are missing (as the other vendor builds).
*/
ENTRY(Reset_Handler)

_estack = ORIGIN(RAM) + LENGTH(RAM);
_board_rescue = _estack;                 /* 0x20017FE0: 4 words */
_board_bootloader_flag = 0x20017FFC;     /* unused behind Witmod's bootloader */

_Min_Heap_Size = 0x200;
_Min_Stack_Size = 0x400;

BASE_ADDR = 0x08000000;
W669_HEADER = 0x08010000;
W669_KEEP = 0x08021800;
W669_KEEP_END = 0x08022000;

MEMORY
{
FLASH_A (rx)    : ORIGIN = 0x08004000, LENGTH = 0x0C000
W669_HDR (r)    : ORIGIN = 0x08010000, LENGTH = 0x00800
FLASH_B (rx)    : ORIGIN = 0x08010800, LENGTH = 0x11000
SA_PAGE (r)     : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS - 2048 - SW_PAGE_SIZE, LENGTH = 2048 + SW_PAGE_SIZE
FLASH_WL (r)    : ORIGIN = BASE_ADDR + WL_BASE_ADDRESS, LENGTH = FLASH_SIZE - WL_BASE_ADDRESS
RAM (xrw)       : ORIGIN = 0x20000000, LENGTH = 96K - 32
}

_sa_page = ORIGIN(SA_PAGE);
_sw_page = SW_PAGE_SIZE ? ORIGIN(SA_PAGE) + 2048 : 0;
_sl_page = LIGHT_PAGE_SIZE ? BASE_ADDR + FLASH_SIZE : 0;

SECTIONS
{
  .isr_vector :
  {
    . = ALIGN(4);
    _soul_app_start = .;
    KEEP(*(.isr_vector))
    . = ALIGN(4);
  } >FLASH_A
  ASSERT(_soul_app_start == APP_ORIGIN && APP_ORIGIN == 0x08004000, "vector table is not at 0x08004000")

  .soul_image :
  {
    . = ALIGN(4);
    KEEP(*(.soul_image))
  } >FLASH_A

  /* What must be whole before anything else can run: an update interrupted
     after the header sector went in still has these (they come first in the
     stream), so the image check runs and sends the board back to update mode */
  .text_start :
  {
    . = ALIGN(4);
    *(.text.Reset_Handler)
    *(.text.soul_reset_c*)
    *(.text.soul_image_crc_sw*)
    *(.text.soul_image_ok*)
    *(.text.soul_leave_now*)
    *(.text.soul_w669_invalidate*)
    *(.text.soul_request*)
    *(.text.soul_rescue_load*)
    *(.text.soul_rescue_store*)
    *(.text.soul_erase_own_pages*)
    *(.text.soul_quiesce*)
    *(.text.*_Handler)
    *(.text.flash_erase)
    *(.text.flash_unlock)
    *(.text.flash_lock)
    *(.text.flash_flag_clear)
    *(.text.flash_sector_erase)
    *(.text.flash_operation_wait_for)
    *(.text.flash_operation_status_get)
    *(.text.crm_periph_clock_enable)
    *(.text.pwc_battery_powered_domain_access)
    *(.text.ertc_bpr_data_read)
    *(.text.ertc_bpr_data_write)
    . = ALIGN(4);
  } >FLASH_A

  /* (The big ones first: the first function that does not fit leaves the rest of
     FLASH_A empty, and one of 944 bytes made FLASH_B run over) */
  .text_a :
  {
    . = ALIGN(4);
    *(.text.rgb_task .text.sa_command .text.matrix_scan_key .text.soul_command)
    *(.text.run_passes .text.command_process .text.sw_find .text.tud_task_ext)
    *(.text.sa_chain_start .text.sa_learn_task .text.intent_step_cfm*)
    *(.text.soul_init .text.advanced_key_process .text.layout_process_key)
    *(.text.dcd_int_handler .text.soul_layout_task .text.sl_command)
    *(.text)
    *(.text*)
    *(.glue_7)
    *(.glue_7t)
    *(.eh_frame)
    . = ALIGN(4);
  } >FLASH_A

  /* The bootloader's header and info block, alone in their sector */
  .w669_header :
  {
    KEEP(*(.w669_header))
  } >W669_HDR
  ASSERT(ADDR(.w669_header) == W669_HEADER, "W669 header is not at 0x08010000")
  ASSERT(SIZEOF(.w669_header) == 0xC0, "W669 header + info block size")

  .text_b :
  {
    . = ALIGN(4);
    *(.text)
    *(.text*)
    *(.glue_7)
    *(.glue_7t)
    *(.eh_frame)
    . = ALIGN(4);
  } >FLASH_B

  .init_fini :
  {
    KEEP (*(.init))
    KEEP (*(.fini))
    . = ALIGN(4);
    _etext = .;
  } >FLASH_B

  /* All constants in one place: merged strings can't be split over two
     regions (ld: no relaxation with --enable-non-contiguous-regions) */
  .rodata :
  {
    . = ALIGN(4);
    *(.rodata)
    *(.rodata*)
    . = ALIGN(4);
  } >FLASH_B

  .ARM.extab   : { *(.ARM.extab* .gnu.linkonce.armextab.*) } >FLASH_B
  .ARM : {
    __exidx_start = .;
    *(.ARM.exidx*)
    __exidx_end = .;
  } >FLASH_B

  .preinit_array     :
  {
    PROVIDE_HIDDEN (__preinit_array_start = .);
    KEEP (*(.preinit_array*))
    PROVIDE_HIDDEN (__preinit_array_end = .);
  } >FLASH_B
  .init_array :
  {
    PROVIDE_HIDDEN (__init_array_start = .);
    KEEP (*(SORT(.init_array.*)))
    KEEP (*(.init_array*))
    PROVIDE_HIDDEN (__init_array_end = .);
  } >FLASH_B
  .fini_array :
  {
    PROVIDE_HIDDEN (__fini_array_start = .);
    KEEP (*(SORT(.fini_array.*)))
    KEEP (*(.fini_array*))
    PROVIDE_HIDDEN (__fini_array_end = .);
  } >FLASH_B

  _sidata = LOADADDR(.data);

  .data :
  {
    . = ALIGN(4);
    _sdata = .;
    *(.ramfunc)
    *(.ramfunc*)
    *(.data)
    *(.data*)
    . = ALIGN(4);
    _edata = .;
  } >RAM AT> FLASH_B

  /* End of what is written to flash (build.py checks it against the file) */
  _soul_app_end = LOADADDR(.data) + SIZEOF(.data);
  ASSERT(_soul_app_end <= W669_KEEP, "the program runs into Witmod's identity record (0x08021800)")
  ASSERT(ORIGIN(SA_PAGE) >= W669_KEEP_END, "Soul's pages must sit above Witmod's identity record")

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

  /DISCARD/ :
  {
    libc.a ( * )
    libm.a ( * )
    libgcc.a ( * )
  }

  .ARM.attributes 0 : { *(.ARM.attributes) }
}
