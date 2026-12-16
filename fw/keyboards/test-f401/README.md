# Soul F401 test (compile-only)

A build target for the `stm32f401xx` driver (STM32F401xE / STM32F411xE, 84 MHz,
8 MHz crystal, USB on OTG_FS PA11/PA12, factory ROM DFU bootloader). The key
matrix is the HE60's (3 select lines C13-C15, 9 ADC inputs A0-A7, B0): it is a
placeholder, not any real keyboard's wiring.

**Do not flash this onto a keyboard.** Copy it, then set the crystal, the
multiplexer pins and the key matrix from the board's own schematic or stock
firmware first. On a real board the ROM bootloader is entered with BOOT0 or the
`SP_BOOT` key and cannot be erased, so a wrong image can always be replaced
with `dfu-util -a 0 -s 0x08000000:leave -D firmware.bin`.
