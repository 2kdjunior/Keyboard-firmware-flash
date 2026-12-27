/* STM32G431RB: 128 KB flash, 16 + 6 KB memory, 10 KB core-coupled memory for the loop */
ENTRY(Reset_Handler)
MEMORY {
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 128K
  RAM   (rw)  : ORIGIN = 0x20000000, LENGTH = 22K
  CCM   (rwx) : ORIGIN = 0x10000000, LENGTH = 10K
}
_estack = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS {
  .text : {
    KEEP(*(.isr_vector)) KEEP(*(.isr_vector.irq))
    . = 0x1D8;
    KEEP(*(.info))
    *(.text .text.* .rodata .rodata.*)
    . = ALIGN(8);
  } > FLASH
  .ccm : { _sccm = .; *(.ccm .ccm.*) . = ALIGN(4); _eccm = .; } > CCM AT > FLASH
  _siccm = LOADADDR(.ccm);
  .data : { _sdata = .; *(.data .data.*) . = ALIGN(4); _edata = .; } > RAM AT > FLASH
  _sidata = LOADADDR(.data);
  _image_length = LOADADDR(.data) + SIZEOF(.data) - ORIGIN(FLASH);
  .bss (NOLOAD) : { _sbss = .; *(.bss .bss.* COMMON) . = ALIGN(4); _ebss = .; } > RAM
  /DISCARD/ : { *(.ARM.exidx* .ARM.attributes .comment .note*) }
}
ASSERT(_ebss < _estack - 1024, "memory full")
